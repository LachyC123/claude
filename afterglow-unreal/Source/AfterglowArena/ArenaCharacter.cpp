#include "ArenaCharacter.h"
#include "ArenaGameState.h"
#include "ArenaGameMode.h"
#include "ArenaPlayerState.h"
#include "ArenaEntities.h"
#include "ArenaWorld.h"
#include "ArenaFx.h"
#include "ArenaAudio.h"
#include "ArenaMap.h"
#include "ArenaSettings.h"
#include "Camera/CameraComponent.h"
#include "GameFramework/SpringArmComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Animation/AnimSequence.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Net/UnrealNetwork.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Runtime/Launch/Resources/Version.h"

// ============================================================================ movement
UArenaMovement::UArenaMovement()
{
	SetIsReplicatedByDefault(true);
	GravityScale = Arena::Gravity / 980.f;
	JumpZVelocity = Arena::JumpV;
	MaxWalkSpeed = 660.f;
	MaxAcceleration = 6000.f;
	BrakingDecelerationWalking = 4500.f;
	GroundFriction = 12.f;
	AirControl = 0.27f;
	AirControlBoostMultiplier = 1.f;
	FallingLateralFriction = 0.f;
	BrakingDecelerationFalling = 0.f;
	MaxStepHeight = Arena::StepH;
	bOrientRotationToMovement = false;
	bUseSeparateBrakingFriction = false;
	NetworkSmoothingMode = ENetworkSmoothingMode::Exponential;
}

float UArenaMovement::GetMaxSpeed() const
{
	const AArenaCharacter* C = Cast<AArenaCharacter>(CharacterOwner);
	if (!C) return Super::GetMaxSpeed();
	if (const AArenaGameState* GS = C->GS()) if (GS->IsFrozen()) return 0.f;
	if (!C->bAlive) return 0.f;
	const float Mul = C->RecT > 0 ? Arena::StreamRecSpeedMul : C->CastT > 0 ? 0.45f : 1.f;
	return C->Def().Speed * Mul;
}
float UArenaMovement::GetMaxAcceleration() const
{
	const AArenaCharacter* C = Cast<AArenaCharacter>(CharacterOwner);
	if (C) if (const AArenaGameState* GS = C->GS()) if (GS->IsFrozen()) return 0.f;
	return Super::GetMaxAcceleration();
}

void UArenaMovement::CalcVelocity(float Dt, float Friction, bool bFluid, float Braking)
{
	AArenaCharacter* C = Cast<AArenaCharacter>(CharacterOwner);
	AArenaGameState* GS = C ? C->GS() : nullptr;
	bRiding = false; bSurfing = false;
	if (C && GS && C->bAlive && !GS->IsFrozen())
	{
		const float Now = GS->Now();
		const FVector Feet = UpdatedComponent->GetComponentLocation() - FVector(0, 0, Arena::HalfH);
		const FVector Wish = Acceleration.GetSafeNormal2D();
		const bool bJump = CharacterOwner->bPressedJump;
		// Breaker: allies surf it, enemies are shoved (both predicted)
		for (const TWeakObjectPtr<AWaveActor>& W : GS->Waves)
		{
			if (!W.IsValid() || !W->InWave(Feet, Now)) continue;
			const FVector D(W->Dir.X, W->Dir.Y, 0);
			if (W->Team == C->Team)
			{
				if (bJump || !IsMovingOnGround()) continue;
				Velocity = D * Arena::WaveSpeed + Wish * 300.f; bSurfing = true;
			}
			else { Velocity.X = D.X * Arena::WaveSpeed * 1.05f; Velocity.Y = D.Y * Arena::WaveSpeed * 1.05f; }
			return;
		}
		// Slipstream: either team may ride; jump hops off keeping the speed
		if (IsMovingOnGround() && !bJump)
			for (const TWeakObjectPtr<AStreamActor>& S : GS->Streams)
			{
				if (!S.IsValid() || !S->Active(Now)) continue;
				FStreamProbe P;
				if (!S->Probe(Feet, P) || P.Dist > Arena::StreamHalfW || FMath::Abs(P.Z - Feet.Z) > 120.f) continue;
				Velocity = P.Tangent * Arena::StreamSpeed + P.ToCentre * 3.f + Wish * 250.f;
				Velocity.Z = 0;
				bRiding = true;
				return;
			}
	}
	Super::CalcVelocity(Dt, Friction, bFluid, Braking);
}

void UArenaMovement::UpdateCharacterStateBeforeMovement(float Dt)
{
	Super::UpdateCharacterStateBeforeMovement(Dt);
	AArenaCharacter* C = Cast<AArenaCharacter>(CharacterOwner);
	AArenaGameState* GS = C ? C->GS() : nullptr;
	if (BumpCd > 0) { BumpCd -= Dt; return; }
	if (!C || !GS || GS->IsFrozen() || !C->bAlive) return;
	const FVector Feet = UpdatedComponent->GetComponentLocation() - FVector(0, 0, Arena::HalfH);
	for (const TWeakObjectPtr<ABumperActor>& B : GS->Bumpers)
	{
		if (!B.IsValid()) continue;
		const FVector BP = B->GetActorLocation();
		if (FVector::Dist2D(BP, Feet) > Arena::BumperR + Arena::PlayerR || Feet.Z < BP.Z - 60.f || Feet.Z > BP.Z + 130.f) continue;
		// only speed beyond a normal run (current, wave, another bumper) is converted into extra launch
		const float InS = FMath::Clamp(Velocity.Size2D() - Arena::BumperInFloor, 0.f, Arena::BumperInCap);
		const float H = Arena::BumperBaseH + Arena::BumperInH * InS;
		Velocity = FVector(B->Dir.X, B->Dir.Y, 0).GetSafeNormal() * H;
		Velocity.Z = Arena::BumperBaseV + Arena::BumperInV * InS;
		SetMovementMode(MOVE_Falling);
		BumpCd = Arena::BumperCd;
		if (C->HasAuthority()) GS->MC_Bump(BP, C->PlayerId(), InS);
		break;
	}
}

// ============================================================================ character
AArenaCharacter::AArenaCharacter(const FObjectInitializer& OI)
	: Super(OI.SetDefaultSubobjectClass<UArenaMovement>(ACharacter::CharacterMovementComponentName))
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(Arena::PlayerR, Arena::HalfH);
	bUseControllerRotationYaw = true; bUseControllerRotationPitch = false; bUseControllerRotationRoll = false;
#if ENGINE_MAJOR_VERSION == 5 && ENGINE_MINOR_VERSION >= 5
	SetNetUpdateFrequency(60.f); SetMinNetUpdateFrequency(30.f);
#else
	NetUpdateFrequency = 60.f; MinNetUpdateFrequency = 30.f;
#endif

	Arm = CreateDefaultSubobject<USpringArmComponent>(TEXT("Arm"));
	Arm->SetupAttachment(GetCapsuleComponent());
	Arm->SetRelativeLocation(FVector(0, 0, 75.f));
	Arm->TargetArmLength = 460.f;
	Arm->SocketOffset = FVector(0, 55.f, 0);
	Arm->bUsePawnControlRotation = true;
	Arm->bDoCollisionTest = true;
	Arm->ProbeSize = 14.f;
	Arm->ProbeChannel = ECC_Camera;
	Arm->bEnableCameraLag = false;
	Cam = CreateDefaultSubobject<UCameraComponent>(TEXT("Cam"));
	Cam->SetupAttachment(Arm, USpringArmComponent::SocketName);
	Cam->SetFieldOfView(100.f);

	Body = CreateDefaultSubobject<USceneComponent>(TEXT("Body"));
	Body->SetupAttachment(GetCapsuleComponent());
	Body->SetRelativeLocation(FVector(0, 0, -Arena::HalfH));

	GetMesh()->SetRelativeLocation(FVector(0, 0, -Arena::HalfH));
	GetMesh()->SetRelativeRotation(FRotator(0, -90.f, 0));
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	GetMesh()->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
}

void AArenaCharacter::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(AArenaCharacter, Team); DOREPLIFETIME(AArenaCharacter, Op); DOREPLIFETIME(AArenaCharacter, Health);
	DOREPLIFETIME(AArenaCharacter, bAlive); DOREPLIFETIME(AArenaCharacter, Ult); DOREPLIFETIME(AArenaCharacter, AbilCd);
	DOREPLIFETIME(AArenaCharacter, RecT); DOREPLIFETIME(AArenaCharacter, CastT); DOREPLIFETIME(AArenaCharacter, ProtT);
	DOREPLIFETIME(AArenaCharacter, RespawnT);
}

int32 AArenaCharacter::PlayerId() const { return GetPlayerState() ? GetPlayerState()->GetPlayerId() : -1; }
AArenaGameState* AArenaCharacter::GS() const { return GetWorld() ? GetWorld()->GetGameState<AArenaGameState>() : nullptr; }

void AArenaCharacter::BeginPlay()
{
	Super::BeginPlay();
	BuildVisual();
	if (IsLocallyControlled())
	{
		UStaticMesh* Cyl = AArenaWorld::Cylinder(); UStaticMesh* Cone = AArenaWorld::Cone(); UStaticMesh* Sph = AArenaWorld::Sphere();
		auto Mk = [this](UStaticMesh* M, const FVector& S, const FLinearColor& C) {
			UStaticMeshComponent* P = NewObject<UStaticMeshComponent>(this);
			P->SetStaticMesh(M); P->SetUsingAbsoluteLocation(true); P->SetUsingAbsoluteRotation(true); P->SetUsingAbsoluteScale(true);
			P->SetupAttachment(RootComponent); P->SetCollisionEnabled(ECollisionEnabled::NoCollision); P->SetCastShadow(false);
			P->SetWorldScale3D(S); P->SetMaterial(0, AArenaFx::AddMat(this, C, 2.f)); P->SetVisibility(false); P->RegisterComponent();
			return P;
		};
		PreviewBase = Mk(Cyl, FVector(1.9f, 1.9f, 0.1f), FLinearColor(0.3f, 1.f, 0.5f));
		PreviewArrow = Mk(Cone, FVector(0.8f, 0.8f, 1.0f), FLinearColor(1.f, 0.85f, 0.3f));
		for (int32 i = 0; i < 14; i++) PreviewArc.Add(Mk(Sph, FVector(0.12f), FLinearColor(1.f, 0.9f, 0.5f)));
	}
}

void AArenaCharacter::OnRep_Identity() { BuildVisual(); bGatesDone = false; }

void AArenaCharacter::OnRep_Alive()
{
	SetActorEnableCollision(bAlive);
	if (bAlive) { DeathT = 9; SpawnT = 0; }
	else if (DeathT > 5) DeathT = 0;
}

void AArenaCharacter::ApplyGateIgnores()
{
	AArenaWorld* W = AArenaWorld::Get(this);
	if (!W || bGatesDone) return;
	for (int32 T = 0; T < 2; T++)
		for (UPrimitiveComponent* G : W->GatesFor(T)) GetCapsuleComponent()->IgnoreComponentWhenMoving(G, T == Team);
	bGatesDone = true;
}

FVector AArenaCharacter::PosAt(float T) const
{
	if (History.Num() == 0) return GetActorLocation();
	if (T >= History.Last().T) return History.Last().P;
	for (int32 i = History.Num() - 1; i > 0; i--)
		if (History[i - 1].T <= T)
		{
			const float A = (T - History[i - 1].T) / FMath::Max(1e-4f, History[i].T - History[i - 1].T);
			return FMath::Lerp(History[i - 1].P, History[i].P, A);
		}
	return History[0].P;
}

// ---------------------------------------------------------------------------- visuals
namespace
{
	UMaterialInterface* RimBase()
	{
		static TWeakObjectPtr<UMaterialInterface> M; static bool bTried = false;
		if (!bTried) { bTried = true; M = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_ArenaRim.M_ArenaRim"), nullptr, LOAD_NoWarn | LOAD_Quiet); }
		return M.Get();
	}
	FLinearColor Rgb(uint32 X) { return FLinearColor(FColor((uint8)((X >> 16) & 255), (uint8)((X >> 8) & 255), (uint8)(X & 255))); }
}

void AArenaCharacter::BuildVisual()
{
	if (bVisualBuilt && BuiltOp == Op && BuiltTeam == Team) return;
	bVisualBuilt = true; BuiltOp = Op; BuiltTeam = Team;
	for (UStaticMeshComponent* P : Parts) if (P) P->DestroyComponent();
	Parts.Reset(); RimMats.Reset();
	const FString Name = Op == EArenaOp::Riptide ? TEXT("Riptide") : TEXT("Clank");
	// imported Tripo character (Tools/setup_assets.py) or the procedural stand-in
	USkeletalMesh* SK = LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("/Game/Characters/%s/SK_%s.SK_%s"), *Name, *Name, *Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
	bSkeletal = SK != nullptr;
	if (SK)
	{
		GetMesh()->SetSkeletalMesh(SK);
		const float Height = SK->GetBounds().BoxExtent.Z * 2.f;
		const float Want = Op == EArenaOp::Riptide ? 182.f : 190.f;
		GetMesh()->SetRelativeScale3D(FVector(Height > 1.f ? Want / Height : 1.f));
		// face the actor's forward: measure where the toes point (foot -> ball) in the reference pose
		// instead of trusting the export's axis convention
		{
			const FReferenceSkeleton& RS = SK->GetRefSkeleton();
			auto CompPos = [&RS](FName Bone) -> FVector
			{
				int32 I = RS.FindBoneIndex(Bone);
				if (I == INDEX_NONE) return FVector::ZeroVector;
				FTransform T = FTransform::Identity;
				while (I != INDEX_NONE) { T = T * RS.GetRefBonePose()[I]; I = RS.GetParentIndex(I); }
				return T.GetLocation();
			};
			const FVector Toes = CompPos("ball_l") + CompPos("ball_r") - CompPos("foot_l") - CompPos("foot_r");
			const float MeshYaw = Toes.SizeSquared2D() > 1.f ? -FMath::RadiansToDegrees(FMath::Atan2(Toes.Y, Toes.X)) : 0.f;
			GetMesh()->SetRelativeRotation(FRotator(0, MeshYaw, 0));
		}
		auto A = [&](const TCHAR* Clip) { return LoadObject<UAnimSequence>(nullptr, *FString::Printf(TEXT("/Game/Characters/%s/A_%s_%s.A_%s_%s"), *Name, *Name, Clip, *Name, Clip), nullptr, LOAD_NoWarn | LOAD_Quiet); };
		AnimIdle = A(TEXT("Idle")); AnimRun = A(TEXT("Run")); AnimJump = A(TEXT("Jump")); AnimSurf = A(TEXT("Surf")); AnimHit = A(TEXT("Hit")); AnimWin = A(TEXT("Win"));
		GetMesh()->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		CurAnim = nullptr;
		GetMesh()->SetVisibility(true);
		if (UMaterialInterface* Rim = RimBase())
		{
			UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(Rim, this);
			M->SetVectorParameterValue(TEXT("Color"), Arena::TeamColor[Team]);
			GetMesh()->SetOverlayMaterial(M); RimMats.Add(M);
		}
	}
	else
	{
		GetMesh()->SetVisibility(false);
		BuildFallback();
	}
	// team ring under the feet: identity at a glance from any angle
	if (Ring) Ring->DestroyComponent(); // rebuilt on operator/team change: don't stack rings
	Ring = NewObject<UStaticMeshComponent>(this);
	Ring->SetStaticMesh(AArenaWorld::Cylinder()); Ring->SetupAttachment(Body);
	Ring->SetRelativeLocation(FVector(0, 0, 3)); Ring->SetRelativeScale3D(FVector(1.1f, 1.1f, 0.02f));
	Ring->SetCollisionEnabled(ECollisionEnabled::NoCollision); Ring->SetCastShadow(false);
	Ring->SetMaterial(0, AArenaFx::AddMat(this, Arena::TeamColor[Team], 1.6f));
	Ring->RegisterComponent();
	Parts.Add(Ring);
}

void AArenaCharacter::BuildFallback()
{
	UStaticMesh* Cube = AArenaWorld::Cube(); UStaticMesh* Cyl = AArenaWorld::Cylinder(); UStaticMesh* Sph = AArenaWorld::Sphere(); UStaticMesh* Cone = AArenaWorld::Cone();
	UMaterialInterface* Rim = RimBase();
	auto P = [&](USceneComponent* Parent, UStaticMesh* M, const FVector& Loc, const FVector& Scl, const FLinearColor& C, const FRotator& R = FRotator::ZeroRotator) {
		UStaticMeshComponent* X = NewObject<UStaticMeshComponent>(this);
		X->SetStaticMesh(M); X->SetupAttachment(Parent);
		X->SetRelativeLocationAndRotation(Loc, R); X->SetRelativeScale3D(Scl);
		X->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		if (M) X->SetMaterial(0, AArenaWorld::Paint(this, C));
		if (M && Rim) { UMaterialInstanceDynamic* RM = UMaterialInstanceDynamic::Create(Rim, this); RM->SetVectorParameterValue(TEXT("Color"), Arena::TeamColor[Team]); X->SetOverlayMaterial(RM); RimMats.Add(RM); }
		X->RegisterComponent(); Parts.Add(X);
		return X;
	};
	auto Pivot = [&](const FVector& Loc) { return P(Body, nullptr, Loc, FVector(1), FLinearColor::White); };
	const FLinearColor Tc = Arena::TeamColor[Team];
	if (Op == EArenaOp::Riptide)
	{
		// LIDO RESCUE skater: orange jacket, navy wetsuit, water tank, arm cannon, inline skates
		const FLinearColor Jacket = Rgb(0xe0582e), Navy = Rgb(0x1f2a44), Skin = Rgb(0xe0a988), Tank = Rgb(0x7fe0ea), Brass = Rgb(0xd4a33a), Grey = Rgb(0x8a8f99);
		LegL = Pivot(FVector(0, -14, 92)); LegR = Pivot(FVector(0, 14, 92));
		for (UStaticMeshComponent* L : { LegL.Get(), LegR.Get() })
		{
			P(L, Cyl, FVector(0, 0, -42), FVector(0.2f, 0.2f, 0.84f), Navy);
			P(L, Sph, FVector(6, 0, -45), FVector(0.2f), Rgb(0x2a2a2a)); // knee pad
			P(L, Cube, FVector(6, 0, -84), FVector(0.38f, 0.17f, 0.16f), Rgb(0x7a5236)); // boot
			for (int32 w = 0; w < 3; w++) P(L, Cyl, FVector(-6 + w * 12, 0, -95), FVector(0.1f, 0.1f, 0.04f), Tank, FRotator(0, 0, 90));
		}
		P(Body, Cube, FVector(0, 0, 128), FVector(0.36f, 0.5f, 0.55f), Jacket);
		P(Body, Cube, FVector(17, 0, 128), FVector(0.04f, 0.2f, 0.5f), Navy);
		P(Body, Cube, FVector(0, 0, 103), FVector(0.37f, 0.51f, 0.08f), Rgb(0xb8452a)); // jacket hem
		P(Body, Cube, FVector(0, 0, 126), FVector(0.38f, 0.52f, 0.05f), Rgb(0x333333)); // harness strap
		Head = Pivot(FVector(0, 0, 160));
		P(Head, Sph, FVector(0, 0, 14), FVector(0.3f, 0.26f, 0.32f), Skin);
		P(Head, Sph, FVector(-2, 0, 25), FVector(0.3f, 0.27f, 0.14f), Rgb(0xb08a4a)); // hair
		P(Head, Cube, FVector(13, 0, 18), FVector(0.03f, 0.18f, 0.03f), Rgb(0x1a1a1a)); // brow
		// water tank with brass caps and a hose
		P(Body, Cyl, FVector(-26, 0, 138), FVector(0.34f, 0.34f, 0.55f), Tank);
		P(Body, Cyl, FVector(-26, 0, 168), FVector(0.22f, 0.22f, 0.08f), Brass);
		P(Body, Cyl, FVector(-26, 0, 108), FVector(0.36f, 0.36f, 0.05f), Brass);
		ArmL = Pivot(FVector(0, -30, 148)); ArmR = Pivot(FVector(0, 30, 148));
		P(ArmL, Cube, FVector(0, 0, -24), FVector(0.16f, 0.16f, 0.48f), Jacket);
		P(ArmL, Sph, FVector(0, 0, -52), FVector(0.12f), Skin);
		P(ArmR, Cube, FVector(0, 0, -20), FVector(0.16f, 0.16f, 0.4f), Jacket);
		P(ArmR, Cyl, FVector(18, 0, -40), FVector(0.17f, 0.17f, 0.46f), Grey, FRotator(-90, 0, 0)); // water cannon
		P(ArmR, Cyl, FVector(42, 0, -40), FVector(0.12f, 0.12f, 0.08f), Tank, FRotator(-90, 0, 0));
		P(ArmR, Cyl, FVector(-4, 0, -40), FVector(0.06f, 0.06f, 0.5f), Rgb(0xa0a0a0), FRotator(-50, 0, 0)); // hose
	}
	else
	{
		// tin-toy change machine: red boxy body, cream front panel, brass coin slot, goggle eyes
		const FLinearColor Red = Rgb(0xc23a30), Cream = Rgb(0xefe2c4), Brass = Rgb(0xc9973a), Grey = Rgb(0x80858f), Dark = Rgb(0x2a2a30), Teal = Rgb(0x5fb3b0);
		LegL = Pivot(FVector(0, -17, 82)); LegR = Pivot(FVector(0, 17, 82));
		for (UStaticMeshComponent* L : { LegL.Get(), LegR.Get() })
		{
			P(L, Cyl, FVector(0, 0, -20), FVector(0.17f, 0.17f, 0.4f), Grey);
			P(L, Cube, FVector(0, 0, -52), FVector(0.24f, 0.22f, 0.34f), Red);
			P(L, Cube, FVector(8, 0, -76), FVector(0.42f, 0.28f, 0.14f), Dark);
			P(L, Cube, FVector(18, 0, -70), FVector(0.1f, 0.26f, 0.06f), Brass);
		}
		P(Body, Cube, FVector(0, 0, 122), FVector(0.55f, 0.64f, 0.66f), Red);
		P(Body, Cube, FVector(28, 0, 124), FVector(0.03f, 0.46f, 0.5f), Cream);
		P(Body, Cube, FVector(31, 0, 128), FVector(0.06f, 0.24f, 0.08f), Brass); // coin tray
		P(Body, Cube, FVector(31, -14, 104), FVector(0.03f, 0.14f, 0.1f), Teal);
		P(Body, Cyl, FVector(-30, 0, 112), FVector(0.4f, 0.4f, 0.06f), Cream, FRotator(90, 0, 0)); // pinball plunger disc
		P(Body, Cube, FVector(0, 0, 88), FVector(0.4f, 0.5f, 0.12f), Grey);
		Head = Pivot(FVector(0, 0, 158));
		P(Head, Cube, FVector(0, 0, 16), FVector(0.34f, 0.38f, 0.28f), Red);
		P(Head, Cube, FVector(17, 0, 16), FVector(0.03f, 0.3f, 0.2f), Cream);
		for (float Y : { -8.f, 8.f })
		{
			P(Head, Cyl, FVector(19, Y, 18), FVector(0.13f, 0.13f, 0.06f), Brass, FRotator(90, 0, 0));
			P(Head, Cyl, FVector(21, Y, 18), FVector(0.08f, 0.08f, 0.04f), Rgb(0xbfe6ff), FRotator(90, 0, 0));
		}
		ArmL = Pivot(FVector(0, -40, 146)); ArmR = Pivot(FVector(0, 40, 146));
		for (UStaticMeshComponent* A : { ArmL.Get(), ArmR.Get() })
		{
			P(A, Sph, FVector(0, 0, 0), FVector(0.26f), Red);
			P(A, Cyl, FVector(0, 0, -20), FVector(0.1f, 0.1f, 0.3f), Grey);
			P(A, Cyl, FVector(0, 0, -44), FVector(0.2f, 0.2f, 0.3f), Brass);
			P(A, Cube, FVector(4, 0, -64), FVector(0.14f, 0.16f, 0.12f), Grey);
		}
		P(ArmR, Cyl, FVector(16, 0, -48), FVector(0.12f, 0.12f, 0.12f), Dark, FRotator(-90, 0, 0)); // token chute
	}
	(void)Cone; (void)Tc;
}

// ---------------------------------------------------------------------------- feedback hooks
void AArenaCharacter::HitFlash(bool bCrit, int32 Amount)
{
	FlashT = 0; FlashPow = bCrit ? 1.f : 0.75f;
	HitStopT = bCrit ? 0.09f : 0.055f;           // a beat of freeze so the hit lands
	SquashT = 0; SquashPow = FMath::Clamp(Amount / 60.f, 0.25f, 0.8f) * (bCrit ? 1.4f : 1.f);
	HitJolt = FMath::VRand() * FVector(1, 1, 0.3f) * (bCrit ? 9.f : 6.f);
}
void AArenaCharacter::PlayFireAnim() { RecoilT = 0; }
void AArenaCharacter::PlayDeath() { DeathT = 0; }
void AArenaCharacter::PlayRespawn() { SpawnT = 0; DeathT = 9; }
void AArenaCharacter::PlayCastAnim(bool bUlt) { CastAnimT = bUlt ? -0.3f : 0.f; }
void AArenaCharacter::PlayLand(float Pow) { SquashT = 0; SquashPow = -FMath::Clamp(Pow * 0.5f, 0.1f, 0.6f); }
void AArenaCharacter::PlayLaunch() { LaunchT = 0; }

float AArenaCharacter::ArmLength() const { return Cam && Arm ? FVector::Dist(Cam->GetComponentLocation(), Arm->GetComponentLocation()) : 460.f; }

// ---------------------------------------------------------------------------- landing / jumping
void AArenaCharacter::Landed(const FHitResult& Hit)
{
	Super::Landed(Hit);
	// the fall speed was cached last tick (Landed runs after vertical velocity is consumed)
}
void AArenaCharacter::OnJumped_Implementation()
{
	Super::OnJumped_Implementation();
	if (IsLocallyControlled()) ArenaAudio::Play(this, EArenaCue::Jump, FVector::ZeroVector, 1.f, 0.5f);
	if (HasAuthority()) if (AArenaGameState* G = GS()) G->MC_Cast(PlayerId(), ArenaCast::Jump, 0, GetActorLocation());
}
bool AArenaCharacter::CanJumpInternal_Implementation() const
{
	const AArenaGameState* G = GS();
	if (!bAlive || (G && G->IsFrozen())) return false;
	return Super::CanJumpInternal_Implementation();
}

// ---------------------------------------------------------------------------- input → server
void AArenaCharacter::PressAbility()
{
	if (!bAlive || (AbilCd > 0.f && RecT <= 0.f)) return;
	if (Op == EArenaOp::Riptide) Server_Slip();
	else { bPreviewing = true; PreviewRot = 0; }
}
void AArenaCharacter::ReleaseAbility(bool bCancel)
{
	if (!bPreviewing) return;
	bPreviewing = false;
	if (PreviewBase) PreviewBase->SetVisibility(false);
	if (PreviewArrow) PreviewArrow->SetVisibility(false);
	for (UStaticMeshComponent* A : PreviewArc) A->SetVisibility(false);
	if (!bCancel && bPreviewOk) Server_Bumper(PreviewPos, GetControlRotation().Yaw + PreviewRot);
}
void AArenaCharacter::PressUlt() { if (bAlive && Ult >= 100.f) Server_Ult(); }

void AArenaCharacter::Server_Fire_Implementation(int32 Seq, float Yaw, float Pitch)
{
	if (AArenaGameMode* GM = GetWorld()->GetAuthGameMode<AArenaGameMode>()) GM->Fire(this, Seq, Yaw, Pitch, true);
}
void AArenaCharacter::Server_Slip_Implementation() { if (AArenaGameMode* GM = GetWorld()->GetAuthGameMode<AArenaGameMode>()) GM->ActSlip(this); }
void AArenaCharacter::Server_Bumper_Implementation(FVector_NetQuantize10 Pos, float Yaw) { if (AArenaGameMode* GM = GetWorld()->GetAuthGameMode<AArenaGameMode>()) GM->ActBumper(this, Pos, Yaw); }
void AArenaCharacter::Server_Ult_Implementation() { if (AArenaGameMode* GM = GetWorld()->GetAuthGameMode<AArenaGameMode>()) GM->ActUlt(this); }

void AArenaCharacter::MakeShot(const AArenaCharacter* C, float Yaw, float Pitch, FVector& OutPos, FVector& OutVel)
{
	const FOpDef& O = C->Def();
	UWorld* W = C->GetWorld();
	const FVector Dir = FRotator(Pitch, Yaw, 0).Vector();
	const FRotator YawR(0, Yaw, 0);
	const FVector Right = FRotationMatrix(YawR).GetUnitAxis(EAxis::Y), Fwd = YawR.Vector();
	const FVector Loc = C->GetActorLocation();
	const FVector Pivot = Loc + FVector(0, 0, 75.f) + Right * 55.f;
	FCollisionQueryParams Q = AArenaGameMode::ShotQuery(W, C->Team);
	FHitResult H;
	const float Dist = W->LineTraceSingleByChannel(H, Pivot, Pivot + Dir * 7000.f, ECC_Visibility, Q) ? FMath::Max(500.f, H.Distance) : 7000.f;
	const FVector Target = Pivot + Dir * Dist;
	FVector Muzzle = Loc + Right * 40.f + Fwd * 60.f + FVector(0, 0, 40.f);
	if (W->LineTraceTestByChannel(Loc, Muzzle, ECC_Visibility, Q)) Muzzle = Loc + FVector(0, 0, 40.f);
	FVector D = Target - Muzzle; const float L = D.Size(); D /= FMath::Max(L, 1.f);
	// lob compensation so arcing tokens still land on the crosshair at mid range
	const float Flight = FMath::Min(L, 3000.f) / O.ProjSpeed;
	OutPos = Muzzle;
	OutVel = D * O.ProjSpeed + FVector(0, 0, 0.5f * O.ProjGravity * Flight);
}

// ---------------------------------------------------------------------------- tick
void AArenaCharacter::Tick(float Dt)
{
	Super::Tick(Dt);
	if (!bGatesDone) ApplyGateIgnores();
	if (!bVisualBuilt || BuiltOp != Op || BuiltTeam != Team) BuildVisual();
	if (HasAuthority())
	{
		FPosSample Smp; Smp.T = (float)(GS() ? GS()->Now() : GetWorld()->GetTimeSeconds()); Smp.P = GetActorLocation(); History.Add(Smp);
		if (History.Num() > 40) History.RemoveAt(0, History.Num() - 40);
		// cache fall speed for the landing event
		const float Vz = GetCharacterMovement()->Velocity.Z;
		float& Prev = LastFallZ;
		if (GetCharacterMovement()->IsMovingOnGround() && Prev < -600.f)
			if (AArenaGameState* G = GS()) G->MC_Cast(PlayerId(), ArenaCast::Land, (int32)-Prev, GetActorLocation());
		Prev = GetCharacterMovement()->IsFalling() ? Vz : 0.f;
	}
	if (IsLocallyControlled()) UpdateLocal(Dt);
	UpdateAnim(Dt);
}

void AArenaCharacter::UpdateLocal(float Dt)
{
	AArenaGameState* G = GS();
	AArenaFx* Fx = AArenaFx::Get(this);
	APlayerController* PC = Cast<APlayerController>(GetController());
	// firing: instant local twin + muzzle flash + sound, the server confirms by sequence number
	LocalFireCd -= Dt;
	const bool bCanFire = bAlive && G && G->Phase != EArenaPhase::Countdown && G->Phase != EArenaPhase::Ended && CastT <= 0 && !bPreviewing;
	if (bFireHeld && bCanFire && LocalFireCd <= 0 && PC)
	{
		LocalFireCd = Def().FireInterval;
		const FRotator R = PC->GetControlRotation();
		FVector Pos, Vel; MakeShot(this, R.Yaw, R.Pitch, Pos, Vel);
		++ShotSeq;
		if (Fx) Fx->LocalShot(ShotSeq, Op == EArenaOp::Riptide ? 0 : 1, Team, Pos, Vel);
		Server_Fire(ShotSeq, R.Yaw, R.Pitch);
		RecoilT = 0;
		if (Fx) Fx->AddTrauma(0.04f);
	}
	if (Ult >= 100.f && !bUltWasReady) ArenaAudio::Play(this, EArenaCue::UltReady);
	bUltWasReady = Ult >= 100.f;

	// camera: shake from trauma, FOV punch on hits/launches, small visual recoil, fade own body when close
	if (Cam)
	{
		const float Shake = Fx ? FMath::Square(Fx->Trauma) * FArenaSettings::Get().Shake : 0.f;
		const float T = GetWorld()->GetTimeSeconds();
		const float Kick = RecoilT < 0.15f ? (1.f - RecoilT / 0.15f) : 0.f;
		Cam->SetRelativeRotation(FRotator(FMath::Sin(T * 47.f) * 2.2f * Shake + Kick * 0.8f * FArenaSettings::Get().Shake, FMath::Sin(T * 39.f + 2.f) * 2.2f * Shake, FMath::Sin(T * 31.f) * 1.4f * Shake));
		const float Speed = GetVelocity().Size2D();
		const float SpeedFov = FMath::GetMappedRangeValueClamped(FVector2D(700.f, 1700.f), FVector2D(0.f, 8.f), (double)Speed);
		const float Want = 100.f + SpeedFov + (Fx ? Fx->FovKick : 0.f);
		Cam->SetFieldOfView(FMath::FInterpTo(Cam->FieldOfView, Want, Dt, 10.f));
		const float Len = ArmLength();
		const bool bShow = Len > 140.f;
		Body->SetVisibility(bShow, true);
		if (bSkeletal) GetMesh()->SetVisibility(bShow && bAlive);
	}

	// bumper placement preview: ghost base, launch arrow and the predicted arc
	if (bPreviewing && PC && PreviewBase)
	{
		const FRotator R = PC->GetControlRotation();
		const FVector Dir = R.Vector();
		const FVector Pivot = GetActorLocation() + FVector(0, 0, 75.f) + FRotationMatrix(FRotator(0, R.Yaw, 0)).GetUnitAxis(EAxis::Y) * 55.f;
		FCollisionQueryParams Q = AArenaGameMode::ShotQuery(GetWorld(), Team);
		FHitResult H;
		FVector P = GetWorld()->LineTraceSingleByChannel(H, Pivot, Pivot + Dir * 1600.f, ECC_Visibility, Q) ? H.ImpactPoint + H.ImpactNormal * (H.ImpactNormal.Z < 0.5f ? 110.f : 0.f) : Pivot + Dir * 1600.f;
		const FVector Me = Feet();
		FVector2D Off(P.X - Me.X, P.Y - Me.Y);
		if (Off.Size() > Arena::BumperRange) { Off = Off.GetSafeNormal() * Arena::BumperRange; P = FVector(Me.X + Off.X, Me.Y + Off.Y, FMath::Max(P.Z, Me.Z)); }
		FHitResult G2;
		bPreviewOk = GetWorld()->LineTraceSingleByChannel(G2, P + FVector(0, 0, 70.f), P - FVector(0, 0, 600.f), ECC_Visibility, Q) && G2.ImpactNormal.Z > 0.7f && FMath::Abs(G2.ImpactPoint.Z - Me.Z) < 600.f;
		if (bPreviewOk) P = G2.ImpactPoint;
		PreviewPos = P;
		const float Yaw = R.Yaw + PreviewRot;
		const FVector LD = FRotator(0, Yaw, 0).Vector();
		PreviewBase->SetVisibility(true); PreviewBase->SetWorldLocation(P + FVector(0, 0, 4));
		if (UMaterialInstanceDynamic* M = Cast<UMaterialInstanceDynamic>(PreviewBase->GetMaterial(0))) M->SetVectorParameterValue(TEXT("Color"), bPreviewOk ? FLinearColor(0.3f, 1.f, 0.5f) : FLinearColor(1.f, 0.2f, 0.2f));
		PreviewArrow->SetVisibility(bPreviewOk); PreviewArrow->SetWorldLocation(P + LD * 150.f + FVector(0, 0, 14)); PreviewArrow->SetWorldRotation(FRotationMatrix::MakeFromZX(LD, FVector::UpVector).Rotator());
		// arc of a standing launch (a current or wave adds more)
		const FVector V0 = LD * Arena::BumperBaseH + FVector(0, 0, Arena::BumperBaseV);
		for (int32 i = 0; i < PreviewArc.Num(); i++)
		{
			const float T = (i + 1) * 0.08f;
			PreviewArc[i]->SetVisibility(bPreviewOk);
			PreviewArc[i]->SetWorldLocation(P + FVector(0, 0, 90) + V0 * T - FVector(0, 0, 0.5f * Arena::Gravity * T * T));
		}
	}
}

void AArenaCharacter::UpdateAnim(float Dt)
{
	AArenaGameState* G = GS();
	const float T = GetWorld()->GetTimeSeconds();
	const UArenaMovement* M = Cast<UArenaMovement>(GetCharacterMovement());
	const FVector V = GetVelocity();
	const float Speed = V.Size2D();
	const bool bGround = M && M->IsMovingOnGround();
	const bool bRide = M && (M->bRiding || M->bSurfing);
	FlashT += Dt; HitStopT -= Dt; SquashT += Dt; RecoilT += Dt; CastAnimT += Dt; LaunchT += Dt; DeathT += Dt; SpawnT += Dt;

	// rim overlay: team colour always, white flash on hit
	const float Flash = FlashT < 0.18f ? FlashPow * (1.f - FlashT / 0.18f) : 0.f;
	for (UMaterialInstanceDynamic* R : RimMats) if (R) R->SetScalarParameterValue(TEXT("Flash"), Flash);

	// squash & stretch (hit = squash in, land = squash down, launch = stretch up), hit-stop jolt
	float Sq = 0;
	if (SquashT < 0.35f) Sq = SquashPow * FMath::Exp(-9.f * SquashT) * FMath::Cos(SquashT * 30.f);
	if (LaunchT < 0.4f) Sq -= 0.35f * FMath::Exp(-6.f * LaunchT);
	FVector Scale(1.f + Sq * 0.35f, 1.f + Sq * 0.35f, 1.f - Sq * 0.45f);
	const FVector Jolt = HitStopT > 0 ? HitJolt * (HitStopT / 0.09f) : FVector::ZeroVector;
	// death: pop up, spin, shrink. spawn: grow in with an overshoot
	float Life = 1.f;
	if (!bAlive && DeathT < 9) Life = FMath::Max(0.f, 1.f - DeathT / 0.45f);
	if (bAlive && SpawnT < 0.5f) Life = 1.f + 0.25f * FMath::Sin(SpawnT / 0.5f * PI) * (1.f - SpawnT / 0.5f) - FMath::Max(0.f, 1.f - SpawnT / 0.15f);
	Scale *= FMath::Max(0.001f, Life);
	const float Spin = !bAlive && DeathT < 1.f ? DeathT * 900.f : 0.f;
	Body->SetRelativeLocation(FVector(0, 0, -Arena::HalfH + (!bAlive ? DeathT * 120.f : 0.f)) + Jolt);
	Body->SetRelativeScale3D(Scale);
	Body->SetRelativeRotation(FRotator(0, Spin, 0));
	if (Ring) Ring->SetVisibility(bAlive);

	if (bSkeletal)
	{
		USkeletalMeshComponent* SM = GetMesh();
		SM->GlobalAnimRateScale = HitStopT > 0 ? 0.f : 1.f;
		SM->SetRelativeLocation(FVector(0, 0, -Arena::HalfH) + Jolt);
		UAnimSequence* Want = AnimIdle;
		if (G && G->Phase == EArenaPhase::Ended && G->Winner == Team && AnimWin) Want = AnimWin;
		else if (bRide && AnimSurf) Want = AnimSurf;
		else if (!bGround && AnimJump) Want = AnimJump;
		else if (Speed > 150.f && AnimRun) Want = AnimRun;
		if (Want && Want != CurAnim) { SM->PlayAnimation(Want, Want != AnimJump); CurAnim = Want; }
		if (CurAnim == AnimRun) SM->SetPlayRate(FMath::Clamp(Speed / 600.f, 0.6f, 1.6f));
		else SM->SetPlayRate(1.f);
		return;
	}

	// procedural stand-in animation
	if (HitStopT > 0) return;
	WalkPh += Dt * (bGround ? Speed / 55.f : 0.f);
	const float Swing = bGround && !bRide ? FMath::Clamp(Speed / 600.f, 0.f, 1.f) * 32.f : 0.f;
	const float Air = !bGround ? FMath::Clamp(-V.Z / 800.f, -1.f, 1.f) : 0.f;
	if (LegL) LegL->SetRelativeRotation(FRotator(FMath::Sin(WalkPh) * Swing + (bRide ? 15.f : 0.f) - Air * 20.f, 0, 0));
	if (LegR) LegR->SetRelativeRotation(FRotator(-FMath::Sin(WalkPh) * Swing - (bRide ? 15.f : 0.f) + Air * 20.f, 0, 0));
	const float Rec = RecoilT < 0.12f ? (1.f - RecoilT / 0.12f) : 0.f;
	const float CastK = CastAnimT < 0.5f ? FMath::Sin(FMath::Clamp(CastAnimT, 0.f, 0.5f) / 0.5f * PI) : 0.f;
	if (ArmL) ArmL->SetRelativeRotation(FRotator(-FMath::Sin(WalkPh) * Swing * 0.8f - CastK * 120.f, 0, -8.f - (!bGround ? 35.f : 0.f)));
	if (ArmR) ArmR->SetRelativeRotation(FRotator(FMath::Sin(WalkPh) * Swing * 0.3f + 60.f + Rec * 30.f - CastK * 120.f, 0, 8.f + (!bGround ? 35.f : 0.f)));
	if (Head) Head->SetRelativeRotation(FRotator(0, 0, FMath::Sin(T * 2.f) * 2.f));
	// lean into speed, crouch when riding, bob while running
	const float Lean = FMath::Clamp(Speed / 1500.f, 0.f, 1.f) * (bRide ? 16.f : 8.f);
	const FRotator BR = Body->GetRelativeRotation();
	Body->SetRelativeRotation(FRotator(-Lean, BR.Yaw, FMath::Sin(T * 1.7f) * (bRide ? 6.f : 0.f)));
	Body->AddRelativeLocation(FVector(0, 0, bGround ? FMath::Abs(FMath::Sin(WalkPh)) * Swing * 0.15f - (bRide ? 12.f : 0.f) : 0.f));
}
