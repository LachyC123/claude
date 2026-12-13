using UnrealBuildTool;
using System.Collections.Generic;

public class AfterglowArenaTarget : TargetRules
{
	public AfterglowArenaTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("AfterglowArena");
	}
}
