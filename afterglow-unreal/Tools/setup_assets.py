"""
Afterglow Arena - one-click asset setup for the Unreal editor.

Run once after opening the project:  Tools > Execute Python Script... > Tools/setup_assets.py
(or in the Output Log's Python console:  py "Tools/setup_assets.py")

It creates the three effect materials the game looks for and imports the Tripo3D operators
(skeletal meshes + animation clips) from Art/Tripo into /Game/Characters. Safe to run again:
existing assets are kept unless you delete them first.

Without this script the game still runs: it falls back to lit materials and procedural figures.
"""
import os
import unreal

PROJECT = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())
ART = os.path.join(PROJECT, "Art", "Tripo")
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary
TOOLS = unreal.AssetToolsHelpers.get_asset_tools()

OPERATORS = {
    "Riptide": ["Idle", "Run", "Jump", "Surf", "Win"],
    "Clank": ["Idle", "Run", "Jump", "Win"],
}


def log(msg):
    unreal.log("[AfterglowArena] " + msg)


# ---------------------------------------------------------------------------- materials
def new_material(name):
    path = "/Game/Materials/" + name
    if EAL.does_asset_exist(path):
        log(name + " exists, keeping it")
        return None
    return TOOLS.create_asset(name, "/Game/Materials", unreal.Material, unreal.MaterialFactoryNew())


def param_nodes(mat, x=-600):
    color = MEL.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, x, 0)
    color.set_editor_property("parameter_name", "Color")
    color.set_editor_property("default_value", unreal.LinearColor(1, 1, 1, 1))
    glow = MEL.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, x, 200)
    glow.set_editor_property("parameter_name", "Glow")
    glow.set_editor_property("default_value", 2.0)
    mul = MEL.create_material_expression(mat, unreal.MaterialExpressionMultiply, x + 250, 100)
    MEL.connect_material_expressions(color, "", mul, "A")
    MEL.connect_material_expressions(glow, "", mul, "B")
    return color, glow, mul


def make_glow():
    """Unlit emissive: shots, sparks, bulbs, team trims. Bloom does the rest."""
    mat = new_material("M_ArenaGlow")
    if not mat:
        return
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    _, _, mul = param_nodes(mat)
    MEL.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(mat)
    EAL.save_loaded_asset(mat)
    log("made M_ArenaGlow")


def make_add():
    """Additive unlit: halos, rings, flashes, spray."""
    mat = new_material("M_ArenaAdd")
    if not mat:
        return
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    mat.set_editor_property("two_sided", True)
    _, _, mul = param_nodes(mat)
    MEL.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(mat)
    EAL.save_loaded_asset(mat)
    log("made M_ArenaAdd")


def make_rim():
    """Translucent fresnel overlay on characters: team rim light + white hit flash (param Flash)."""
    mat = new_material("M_ArenaRim")
    if not mat:
        return
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("used_with_skeletal_mesh", True)
    color = MEL.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -900, 0)
    color.set_editor_property("parameter_name", "Color")
    color.set_editor_property("default_value", unreal.LinearColor(0.2, 0.5, 1, 1))
    flash = MEL.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -900, 250)
    flash.set_editor_property("parameter_name", "Flash")
    flash.set_editor_property("default_value", 0.0)
    fres = MEL.create_material_expression(mat, unreal.MaterialExpressionFresnel, -900, 450)
    fres.set_editor_property("exponent", 3.0)
    white = MEL.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -900, 600)
    white.set_editor_property("constant", unreal.LinearColor(6, 6, 6, 1))
    # colour = lerp(team * 3, white, flash)
    team = MEL.create_material_expression(mat, unreal.MaterialExpressionMultiply, -600, 0)
    MEL.connect_material_expressions(color, "", team, "A")
    team.set_editor_property("const_b", 3.0)
    lerp = MEL.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -350, 100)
    MEL.connect_material_expressions(team, "", lerp, "A")
    MEL.connect_material_expressions(white, "", lerp, "B")
    MEL.connect_material_expressions(flash, "", lerp, "Alpha")
    MEL.connect_material_property(lerp, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    # opacity = saturate(fresnel * 0.8 + flash * 0.7)
    rim = MEL.create_material_expression(mat, unreal.MaterialExpressionMultiply, -600, 450)
    MEL.connect_material_expressions(fres, "", rim, "A")
    rim.set_editor_property("const_b", 0.8)
    fl = MEL.create_material_expression(mat, unreal.MaterialExpressionMultiply, -600, 300)
    MEL.connect_material_expressions(flash, "", fl, "A")
    fl.set_editor_property("const_b", 0.7)
    add = MEL.create_material_expression(mat, unreal.MaterialExpressionAdd, -400, 400)
    MEL.connect_material_expressions(rim, "", add, "A")
    MEL.connect_material_expressions(fl, "", add, "B")
    sat = MEL.create_material_expression(mat, unreal.MaterialExpressionSaturate, -200, 400)
    MEL.connect_material_expressions(add, "", sat, "")
    MEL.connect_material_property(sat, "", unreal.MaterialProperty.MP_OPACITY)
    MEL.recompile_material(mat)
    EAL.save_loaded_asset(mat)
    log("made M_ArenaRim")


# ---------------------------------------------------------------------------- characters
def run_import(task):
    TOOLS.import_asset_tasks([task])
    return [p for p in (task.get_editor_property("imported_object_paths") or [])]


def import_mesh(name):
    dest = "/Game/Characters/" + name
    asset = dest + "/SK_" + name
    if EAL.does_asset_exist(asset):
        log(asset + " exists, keeping it")
        return EAL.load_asset(asset)
    src = os.path.join(ART, name, "SK_" + name + ".fbx")
    if not os.path.exists(src):
        unreal.log_warning("missing " + src)
        return None
    ui = unreal.FbxImportUI()
    ui.set_editor_property("import_mesh", True)
    ui.set_editor_property("import_as_skeletal", True)
    ui.set_editor_property("mesh_type_to_import", unreal.FBXImportType.FBXIT_SKELETAL_MESH)
    ui.set_editor_property("import_animations", False)
    ui.set_editor_property("import_materials", True)
    ui.set_editor_property("import_textures", True)
    ui.set_editor_property("create_physics_asset", True)
    sk = ui.get_editor_property("skeletal_mesh_import_data")
    sk.set_editor_property("import_morph_targets", False)
    sk.set_editor_property("convert_scene", True)
    sk.set_editor_property("use_t0_as_ref_pose", True)
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", src)
    task.set_editor_property("destination_path", dest)
    task.set_editor_property("destination_name", "SK_" + name)
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    task.set_editor_property("options", ui)
    run_import(task)
    mesh = EAL.load_asset(asset)
    log(("imported " if mesh else "FAILED to import ") + asset)
    return mesh


def import_clip(name, clip, skeleton):
    dest = "/Game/Characters/" + name
    want = "A_%s_%s" % (name, clip)
    if EAL.does_asset_exist(dest + "/" + want):
        return
    src = os.path.join(ART, name, want + ".fbx")
    if not os.path.exists(src):
        unreal.log_warning("missing " + src)
        return
    ui = unreal.FbxImportUI()
    ui.set_editor_property("import_mesh", False)
    ui.set_editor_property("import_as_skeletal", True)
    ui.set_editor_property("mesh_type_to_import", unreal.FBXImportType.FBXIT_ANIMATION)
    ui.set_editor_property("import_animations", True)
    ui.set_editor_property("import_materials", False)
    ui.set_editor_property("import_textures", False)
    ui.set_editor_property("skeleton", skeleton)
    anim = ui.get_editor_property("anim_sequence_import_data")
    anim.set_editor_property("convert_scene", True)
    anim.set_editor_property("import_bone_tracks", True)
    anim.set_editor_property("remove_redundant_keys", False)
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", src)
    task.set_editor_property("destination_path", dest)
    task.set_editor_property("destination_name", want)
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    task.set_editor_property("options", ui)
    paths = run_import(task)
    # FBX takes can come in as "<name>_Take_001": give the clip the name the game loads
    if not EAL.does_asset_exist(dest + "/" + want):
        for p in paths:
            obj = EAL.load_asset(p)
            if isinstance(obj, unreal.AnimSequence):
                EAL.rename_asset(p.split(".")[0], dest + "/" + want)
                break
    ok = EAL.does_asset_exist(dest + "/" + want)
    if ok:
        seq = EAL.load_asset(dest + "/" + want)
        # loops for the locomotion clips; root motion stays off (movement is the character's job)
        seq.set_editor_property("enable_root_motion", False)
        seq.set_editor_property("force_root_lock", True)  # clips must not drift the mesh away from the capsule
        EAL.save_loaded_asset(seq)
    log(("imported " if ok else "FAILED to import ") + want)


def main():
    # the legacy FBX path honours FbxImportUI exactly; switch Interchange's FBX handler off while we import
    unreal.SystemLibrary.execute_console_command(None, "Interchange.FeatureFlags.Import.FBX false")
    try:
        make_glow()
        make_add()
        make_rim()
        for name, clips in OPERATORS.items():
            mesh = import_mesh(name)
            if not mesh:
                continue
            skeleton = mesh.get_editor_property("skeleton")
            for clip in clips:
                import_clip(name, clip, skeleton)
    finally:
        unreal.SystemLibrary.execute_console_command(None, "Interchange.FeatureFlags.Import.FBX true")
    log("done. Press Play (or Launch) - the operators now use their Tripo meshes.")


main()
