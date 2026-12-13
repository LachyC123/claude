#include "ArenaFx.h"
#include "ArenaWorld.h"
#include "ArenaAudio.h"
#include "ArenaCharacter.h"
#include "ArenaPlayerState.h"
#include "ArenaEntities.h"
#include "ArenaTypes.h"
#include "ArenaMap.h"
#include "Components/StaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Kismet/GameplayStatics.h"
#include "GameFramework/PlayerController.h"

namespace
{
	constexpr int32 PoolSize = 700, LightPool = 12;
	const FLinearColor Gold(1.f, 0.78f, 0.22f), White(1, 1, 1), Water(0.55f, 0.95f, 1.f), Foam(0.95f, 1.f, 0.98f), Coin(1.f, 0.72f, 0.18f);

	UMaterialInterface* LoadMat(const TCHAR* Path)
	{
		return LoadObject<UMaterialInterface>(nullptr, Path, nullptr, LOAD_NoWarn | LOAD_Quiet);
	}
	const TCHAR* StreakName(int32 N)
	{
		switch (N) { case 2: return TEXT("DOUBLE SPLASH!"); case 3: return TEXT("TRIPLE TIDE!"); case 4: return TEXT("RIPTIDE RAMPAGE!"); default: return N >= 5 ? TEXT("UNSTOPPABLE SURGE!") : TEXT(""); }
	}
}

AArenaFx::AArenaFx()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
	bReplicates = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

AArenaFx* AArenaFx::Get(const UObject* Ctx)
{
	static TWeakObjectPtr<AArenaFx> Cached;
	UWorld* W = Ctx ? Ctx->GetWorld() : nullptr;
	if (!W) return nullptr;
	if (Cached.IsValid() && Cached->GetWorld() == W) return Cached.Get();
	for (TActorIterator<AArenaFx> It(W); It; ++It) { Cached = *It; return *It; }
	return nullptr;
}

UMaterialInstanceDynamic* AArenaFx::GlowMat(UObject* Outer, const FLinearColor& C, float Glow)
{
	static TWeakObjectPtr<UMaterialInterface> Base; static bool bTried = false;
	if (!bTried) { bTried = true; Base = LoadMat(TEXT("/Game/Materials/M_ArenaGlow.M_ArenaGlow")); }
	if (!Base.IsValid()) return AArenaWorld::Paint(Outer, C * FMath::Min(Glow, 1.5f));
	UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(Base.Get(), Outer);
	M->SetVectorParameterValue(TEXT("Color"), C); M->SetScalarParameterValue(TEXT("Glow"), Glow);
	return M;
}
UMaterialInstanceDynamic* AArenaFx::AddMat(UObject* Outer, const FLinearColor& C, float Glow)
{
	static TWeakObjectPtr<UMaterialInterface> Base; static bool bTried = false;
	if (!bTried) { bTried = true; Base = LoadMat(TEXT("/Game/Materials/M_ArenaAdd.M_ArenaAdd")); }
	if (!Base.IsValid()) return GlowMat(Outer, C, Glow);
	UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(Base.Get(), Outer);
	M->SetVectorParameterValue(TEXT("Color"), C); M->SetScalarParameterValue(TEXT("Glow"), Glow);
	return M;
}

void AArenaFx::BeginPlay()
{
	Super::BeginPlay();
	Parts.SetNum(PoolSize);
	for (int32 i = 0; i < PoolSize; i++)
	{
		UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this);
		C->SetStaticMesh(AArenaWorld::Sphere());
		C->SetupAttachment(RootComponent);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetCastShadow(false);
		C->SetVisibility(false);
		C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true); C->SetUsingAbsoluteScale(true);
		C->RegisterComponent();
		UMaterialInstanceDynamic* M = AddMat(this, White, 2.f);
		C->SetMaterial(0, M);
		Parts[i].C = C; Parts[i].M = M;
	}
	Lights.SetNum(LightPool);
	for (int32 i = 0; i < LightPool; i++)
	{
		UPointLightComponent* L = NewObject<UPointLightComponent>(this);
		L->SetupAttachment(RootComponent); L->SetUsingAbsoluteLocation(true);
		L->SetCastShadows(false); L->SetIntensity(0); L->SetVisibility(false);
		L->RegisterComponent();
		Lights[i].L = L;
	}
}

// ------------------------------------------------------------------ primitives
void AArenaFx::Particle(const FVector& P, const FVector& V, const FLinearColor& C, float Size, float Life, float Grav, float Drag, EFxShape Shape, bool bAdd)
{
	FFxParticle& X = Parts[NextPart]; NextPart = (NextPart + 1) % Parts.Num();
	X.P = P; X.V = V; X.Size = Size; X.Life = FMath::Max(0.05f, Life); X.Age = 0; X.Grav = Grav; X.Drag = Drag; X.Shape = Shape; X.bLive = true;
	X.Spin = FVector(FMath::FRandRange(-720, 720), FMath::FRandRange(-720, 720), FMath::FRandRange(-720, 720));
	X.bGrow = Shape == EFxShape::Disc;
	UStaticMesh* Mesh = Shape == EFxShape::Sphere ? AArenaWorld::Sphere() : (Shape == EFxShape::Disc || Shape == EFxShape::Coin || Shape == EFxShape::Ring) ? AArenaWorld::Cylinder() : AArenaWorld::Cube();
	if (X.C->GetStaticMesh() != Mesh) X.C->SetStaticMesh(Mesh);
	X.M->SetVectorParameterValue(TEXT("Color"), C);
	X.M->SetScalarParameterValue(TEXT("Glow"), bAdd ? 2.5f : 1.f);
	X.C->SetWorldLocation(P);
	X.C->SetWorldRotation(FRotator(FMath::FRandRange(0, 360), FMath::FRandRange(0, 360), 0));
	X.C->SetVisibility(true);
}

void AArenaFx::Burst(const FVector& P, int32 Count, float Speed, const FLinearColor& C, float Size, float Life, float Grav, EFxShape Shape, float UpBias)
{
	for (int32 i = 0; i < Count; i++)
	{
		FVector D = FMath::VRand(); D.Z = FMath::Abs(D.Z) * UpBias + D.Z * (1 - UpBias);
		Particle(P, D.GetSafeNormal() * Speed * FMath::FRandRange(0.4f, 1.f), C, Size * FMath::FRandRange(0.6f, 1.3f), Life * FMath::FRandRange(0.7f, 1.2f), Grav, 2.f, Shape, true);
	}
}

void AArenaFx::RingWave(const FVector& P, float Radius, const FLinearColor& C, float Life, float Thick)
{
	const int32 N = 28;
	for (int32 i = 0; i < N; i++)
	{
		const float A = i / (float)N * 2 * PI;
		const FVector D(FMath::Cos(A), FMath::Sin(A), 0);
		Particle(P + D * 20.f, D * Radius / Life, C, Thick, Life, 0, 1.5f, EFxShape::Cube, true);
	}
}

void AArenaFx::Flash(const FVector& P, const FLinearColor& C, float Intensity, float Radius, float Life)
{
	FFxLight& L = Lights[NextLight]; NextLight = (NextLight + 1) % Lights.Num();
	L.L->SetWorldLocation(P); L.L->SetLightColor(C); L.L->SetAttenuationRadius(Radius); L.L->SetIntensity(Intensity); L.L->SetVisibility(true);
	L.Age = 0; L.Life = Life; L.Peak = Intensity; L.bLive = true;
}

// ------------------------------------------------------------------ helpers
int32 AArenaFx::MyId() const
{
	const APlayerController* PC = GetWorld()->GetFirstPlayerController();
	return PC && PC->PlayerState ? PC->PlayerState->GetPlayerId() : -1;
}
int32 AArenaFx::MyTeam() const
{
	const APlayerController* PC = GetWorld()->GetFirstPlayerController();
	const AArenaPlayerState* PS = PC ? PC->GetPlayerState<AArenaPlayerState>() : nullptr;
	return PS ? PS->Team : -1;
}
AArenaCharacter* AArenaFx::Char(int32 Id) const
{
	const AGameStateBase* GS = GetWorld()->GetGameState();
	if (!GS) return nullptr;
	for (APlayerState* PS : GS->PlayerArray) if (PS && PS->GetPlayerId() == Id) return Cast<AArenaCharacter>(PS->GetPawn());
	return nullptr;
}
FFxShot* AArenaFx::FindShot(int32 Id) { for (FFxShot& S : Shots) if (S.Id == Id) return &S; return nullptr; }
void AArenaFx::KillShot(int32 i)
{
	if (Shots[i].Core) Shots[i].Core->DestroyComponent();
	if (Shots[i].Halo) Shots[i].Halo->DestroyComponent();
	Shots.RemoveAtSwap(i);
}

// ------------------------------------------------------------------ shots
void AArenaFx::Muzzle(const FVector& P, const FVector& Dir, uint8 Kind, uint8 Team, bool bLocal)
{
	const FLinearColor C = Kind == 0 ? Water : Coin;
	Flash(P, C, bLocal ? 9000.f : 14000.f, 350.f, 0.07f);
	for (int32 i = 0; i < 7; i++)
		Particle(P, (Dir + FMath::VRand() * 0.35f).GetSafeNormal() * FMath::FRandRange(400, 900), i < 2 ? White : C, FMath::FRandRange(4, 8), 0.12f, 0, 6.f, Kind == 0 ? EFxShape::Sphere : EFxShape::Star, true);
	ArenaAudio::Play(this, Kind == 0 ? EArenaCue::SlugFire : EArenaCue::TokenFire, bLocal ? FVector::ZeroVector : P, bLocal ? 1.f : FMath::FRandRange(0.95f, 1.05f), bLocal ? 0.7f : 1.f);
}

static void MakeShotVisual(AArenaFx* Fx, FFxShot& S)
{
	const FLinearColor Body = S.Kind == 0 ? FLinearColor(0.35f, 0.9f, 1.f) : FLinearColor(1.f, 0.75f, 0.2f);
	S.Core = NewObject<UStaticMeshComponent>(Fx);
	S.Core->SetStaticMesh(S.Kind == 0 ? AArenaWorld::Sphere() : AArenaWorld::Cylinder());
	S.Core->SetUsingAbsoluteLocation(true); S.Core->SetUsingAbsoluteRotation(true);
	S.Core->SetupAttachment(Fx->GetRootComponent());
	S.Core->SetCollisionEnabled(ECollisionEnabled::NoCollision); S.Core->SetCastShadow(false);
	S.Core->SetWorldScale3D(S.Kind == 0 ? FVector(0.34f, 0.34f, 0.5f) : FVector(0.34f, 0.34f, 0.06f));
	S.Core->SetMaterial(0, AArenaFx::GlowMat(Fx, Body, 3.f));
	S.Core->RegisterComponent();
	// team-coloured halo so you can tell whose shot is coming at you
	S.Halo = NewObject<UStaticMeshComponent>(Fx);
	S.Halo->SetStaticMesh(AArenaWorld::Sphere());
	S.Halo->SetUsingAbsoluteLocation(true); S.Halo->SetUsingAbsoluteRotation(true);
	S.Halo->SetupAttachment(Fx->GetRootComponent());
	S.Halo->SetCollisionEnabled(ECollisionEnabled::NoCollision); S.Halo->SetCastShadow(false);
	S.Halo->SetWorldScale3D(FVector(0.6f));
	S.Halo->SetMaterial(0, AArenaFx::AddMat(Fx, Arena::TeamColor[S.Team] * 0.6f, 1.5f));
	S.Halo->RegisterComponent();
}

void AArenaFx::LocalShot(int32 Seq, uint8 Kind, uint8 Team, const FVector& Pos, const FVector& Vel)
{
	FFxShot S; S.Id = -Seq; S.Seq = Seq; S.Kind = Kind; S.Team = Team; S.bGhost = true; S.P = Pos; S.V = Vel;
	const FOpDef& O = Arena::Op(Kind == 0 ? EArenaOp::Riptide : EArenaOp::Clank);
	S.Grav = O.ProjGravity; S.Life = O.ProjLife; S.Bounces = O.Ricochet;
	MakeShotVisual(this, S);
	GhostBySeq.Add(Seq, S.Id);
	Shots.Add(S);
	Muzzle(Pos, Vel.GetSafeNormal(), Kind, Team, true);
}

void AArenaFx::OnFire(const FShotInfo& S)
{
	if (S.OwnerId == MyId())
		if (const int32* G = GhostBySeq.Find(S.Seq))
			if (FFxShot* Ghost = FindShot(*G)) { Ghost->Id = S.Id; GhostBySeq.Remove(S.Seq); return; }
	FFxShot V; V.Id = S.Id; V.Kind = S.Kind; V.Team = S.Team; V.P = S.Pos; V.V = S.Vel;
	const FOpDef& O = Arena::Op(S.Kind == 0 ? EArenaOp::Riptide : EArenaOp::Clank);
	V.Grav = O.ProjGravity; V.Life = O.ProjLife; V.Bounces = O.Ricochet;
	MakeShotVisual(this, V);
	Shots.Add(V);
	Muzzle(S.Pos, ((FVector)S.Vel).GetSafeNormal(), S.Kind, S.Team, false);
	if (AArenaCharacter* C = Char(S.OwnerId)) C->PlayFireAnim();
}

void AArenaFx::OnShotEnd(int32 Id, const FVector& Pos, int32 VictimId, uint8 Kind, bool bCrit, bool bBounce)
{
	uint8 Team = 0;
	for (int32 i = 0; i < Shots.Num(); i++)
		if (Shots[i].Id == Id)
		{
			Team = Shots[i].Team;
			if (bBounce) { Shots[i].P = Pos; Shots[i].Bounces = 0; break; }
			KillShot(i); break;
		}
	Impact(Pos, Kind, Team, VictimId > 0, bCrit, bBounce);
}

void AArenaFx::Impact(const FVector& P, uint8 Kind, uint8 Team, bool bPlayer, bool bCrit, bool bBounce)
{
	const FLinearColor C = Kind == 0 ? Water : Coin;
	if (bBounce)
	{
		Burst(P, 10, 700.f, Gold, 5.f, 0.25f, 600.f, EFxShape::Star);
		Flash(P, Gold, 8000.f, 300.f, 0.08f);
		ArenaAudio::Play(this, EArenaCue::Ricochet, P, FMath::FRandRange(0.9f, 1.2f));
		return;
	}
	if (!bPlayer)
	{
		Burst(P, Kind == 0 ? 12 : 8, 500.f, C, 6.f, 0.35f, 1400.f, Kind == 0 ? EFxShape::Sphere : EFxShape::Coin, 0.6f);
		Particle(P, FVector::ZeroVector, Foam, 18.f, 0.18f, 0, 0, EFxShape::Sphere, true);
		ArenaAudio::Play(this, Kind == 0 ? EArenaCue::SlugHit : EArenaCue::TokenHit, P, 1.f, 0.5f);
		return;
	}
	// body hit: big, bright, layered
	Particle(P, FVector::ZeroVector, White, bCrit ? 46.f : 32.f, 0.12f, 0, 0, EFxShape::Sphere, true);
	Burst(P, bCrit ? 26 : 16, bCrit ? 1100.f : 800.f, bCrit ? Gold : C, bCrit ? 9.f : 7.f, 0.4f, 900.f, EFxShape::Star, 0.5f);
	Burst(P, 8, 400.f, Arena::TeamColor[1 - FMath::Min<int32>(Team, 1)], 6.f, 0.3f, 0, EFxShape::Cube);
	RingWave(P, bCrit ? 220.f : 140.f, bCrit ? Gold : White, 0.22f, 6.f);
	Flash(P, bCrit ? Gold : C, bCrit ? 40000.f : 22000.f, 500.f, 0.12f);
}

// ------------------------------------------------------------------ damage + kills
void AArenaFx::OnDamage(int32 VictimId, int32 Amount, int32 FromId, const FVector& Pos, bool bCrit)
{
	const int32 Me = MyId();
	AArenaCharacter* V = Char(VictimId);
	if (V) V->HitFlash(bCrit, Amount);
	if (FromId == Me && VictimId != Me)
	{
		Combo = ComboT > 0 ? Combo + 1 : 1; ComboT = 1.3f;
		HitmarkerT = 0; bHitmarkerCrit = bCrit;
		Numbers.Add({ Pos + FVector(0, 0, 40), FVector(FMath::FRandRange(-60, 60), FMath::FRandRange(-60, 60), 260.f), Amount, bCrit, true, 0 });
		ArenaAudio::Play(this, bCrit ? EArenaCue::Crit : EArenaCue::Hitmarker, FVector::ZeroVector, 1.f + FMath::Min(Combo - 1, 8) * 0.06f);
		FovKick = FMath::Min(FovKick + (bCrit ? 3.5f : 1.6f), 6.f);
		AddTrauma(bCrit ? 0.12f : 0.05f);
	}
	if (VictimId == Me)
	{
		ScreenFlash = FLinearColor(1.f, 0.1f, 0.05f, FMath::Clamp(Amount / 80.f, 0.15f, 0.5f)); ScreenFlashT = 0;
		HurtT = 0; HurtAmt = Amount;
		if (AArenaCharacter* From = Char(FromId))
			if (const APlayerController* PC = GetWorld()->GetFirstPlayerController())
			{
				const FVector D = From->GetActorLocation() - (V ? V->GetActorLocation() : Pos);
				HurtAngle = FMath::FindDeltaAngleDegrees(PC->GetControlRotation().Yaw, D.Rotation().Yaw);
			}
		AddTrauma(Amount / 90.f);
		ArenaAudio::Play(this, EArenaCue::Hurt);
	}
}

void AArenaFx::OnKill(int32 KillerId, int32 VictimId, const FString& How, const FVector& Pos, int32 Streak)
{
	const int32 Me = MyId();
	AArenaCharacter* V = Char(VictimId); AArenaCharacter* K = Char(KillerId);
	const AArenaPlayerState* VPS = V ? V->GetPlayerState<AArenaPlayerState>() : nullptr;
	const AArenaPlayerState* KPS = K ? K->GetPlayerState<AArenaPlayerState>() : nullptr;
	const int32 VT = VPS ? VPS->Team : 0, KT = KPS ? KPS->Team : 1 - VT;
	// elimination: a pop of team-coloured stars, a coin shower, a shock ring and a light pillar
	Particle(Pos + FVector(0, 0, 40), FVector::ZeroVector, White, 90.f, 0.16f, 0, 0, EFxShape::Sphere, true);
	Burst(Pos + FVector(0, 0, 40), 46, 1300.f, Arena::TeamColor[VT], 10.f, 0.7f, 700.f, EFxShape::Star, 0.6f);
	Burst(Pos + FVector(0, 0, 60), 22, 900.f, Coin, 9.f, 1.1f, 2000.f, EFxShape::Coin, 0.9f);
	RingWave(Pos - FVector(0, 0, 80), 520.f, Arena::TeamColor[VT], 0.45f, 14.f);
	for (int32 i = 0; i < 14; i++) Particle(Pos + FVector(FMath::FRandRange(-30, 30), FMath::FRandRange(-30, 30), -80 + i * 30), FVector(0, 0, 900.f), Arena::TeamColor[VT], 18.f - i * 0.8f, 0.5f, 0, 1.f, EFxShape::Sphere, true);
	Flash(Pos, Arena::TeamColor[VT], 80000.f, 1200.f, 0.35f);
	ArenaAudio::Play(this, EArenaCue::Death, Pos);

	FFeedLine L; L.Killer = KPS ? KPS->GetPlayerName() : TEXT("The lido"); L.Victim = VPS ? VPS->GetPlayerName() : TEXT("?"); L.How = How;
	L.KTeam = KT; L.VTeam = VT; L.Age = 0; L.bMine = KillerId == Me || VictimId == Me;
	Feed.Insert(L, 0); if (Feed.Num() > 6) Feed.SetNum(6);

	if (KillerId == Me && VictimId != Me)
	{
		HitmarkerKill = 1.f; HitmarkerT = 0;
		const FString S = StreakName(Streak);
		ShowStamp(S.Len() ? S : FString::Printf(TEXT("ELIMINATED  %s"), *L.Victim), S.Len() ? Gold : White);
		ScreenFlash = FLinearColor(1.f, 0.95f, 0.8f, 0.22f); ScreenFlashT = 0;
		AddTrauma(0.25f); FovKick = FMath::Min(FovKick + 4.f, 7.f);
		ArenaAudio::Play(this, EArenaCue::Kill, FVector::ZeroVector, 1.f + FMath::Min(Streak - 1, 4) * 0.08f);
	}
	if (VictimId == Me)
	{
		ShowStamp(KillerId != Me && KPS ? FString::Printf(TEXT("WASHED OUT BY  %s"), *L.Killer) : FString(TEXT("WASHED OUT")), FLinearColor(1.f, 0.3f, 0.25f));
		ScreenFlash = FLinearColor(0.6f, 0.f, 0.05f, 0.6f); ScreenFlashT = 0;
		AddTrauma(0.6f);
	}
	if (V) V->PlayDeath();
}

// ------------------------------------------------------------------ abilities + movement
void AArenaFx::OnCast(int32 PlayerId, uint8 What, int32 PhaseIdx, const FVector& Pos)
{
	AArenaCharacter* C = Char(PlayerId);
	const AArenaPlayerState* PS = C ? C->GetPlayerState<AArenaPlayerState>() : nullptr;
	const int32 Team = PS ? PS->Team : 0;
	const bool bMine = PlayerId == MyId();
	switch (What)
	{
	case ArenaCast::SlipStart:
		for (int32 i = 0; i < 20; i++) { const float A = i / 20.f * 2 * PI; Particle(Pos + FVector(FMath::Cos(A), FMath::Sin(A), 0) * 60.f, FVector(-FMath::Sin(A), FMath::Cos(A), 0.6f) * 500.f, i & 1 ? Foam : Water, 8.f, 0.5f, 800.f, 1.f, EFxShape::Sphere, true); }
		ArenaAudio::Play(this, EArenaCue::SlipStart, Pos);
		if (C) C->PlayCastAnim(false);
		break;
	case ArenaCast::SlipRelease:
		Burst(Pos, 40, 900.f, Water, 10.f, 0.7f, 1800.f, EFxShape::Sphere, 0.85f);
		RingWave(Pos, 400.f, Foam, 0.4f, 10.f);
		Flash(Pos, Water, 30000.f, 700.f, 0.2f);
		ArenaAudio::Play(this, EArenaCue::SlipRelease, Pos);
		break;
	case ArenaCast::SlipFail: ArenaAudio::Play(this, EArenaCue::Ricochet, Pos, 0.6f); break;
	case ArenaCast::Bumper:
		Burst(Pos + FVector(0, 0, 40), 30, 900.f, Gold, 8.f, 0.5f, 1500.f, EFxShape::Star, 0.8f);
		RingWave(Pos + FVector(0, 0, 10), 320.f, Gold, 0.35f, 10.f);
		Flash(Pos + FVector(0, 0, 100), Gold, 40000.f, 700.f, 0.25f);
		ArenaAudio::Play(this, EArenaCue::BumperPlace, Pos);
		if (C) C->PlayCastAnim(false);
		break;
	case ArenaCast::UltCharge:
	{
		const bool bRip = PS && PS->Op == EArenaOp::Riptide;
		for (int32 i = 0; i < 40; i++)
		{
			const float A = i / 40.f * 4 * PI;
			Particle(Pos + FVector(FMath::Cos(A) * 120.f, FMath::Sin(A) * 120.f, -80 + i * 6), FVector(-FMath::Sin(A), FMath::Cos(A), 0.3f) * 420.f, bRip ? (i & 1 ? Water : Foam) : (i & 1 ? Coin : White), 10.f, 0.6f, 0, 0.5f, bRip ? EFxShape::Sphere : EFxShape::Coin, true);
		}
		Flash(Pos, bRip ? Water : Coin, 50000.f, 900.f, 0.5f);
		ArenaAudio::Play(this, bRip ? EArenaCue::WaveCast : EArenaCue::PinballLaunch, Pos);
		const FString Ult = PS ? Arena::Op(PS->Op).UltName : TEXT("ULT");
		if (!bMine && MyTeam() >= 0 && Team != MyTeam()) ShowBanner(FString::Printf(TEXT("ENEMY %s!"), *Ult.ToUpper()), TEXT(""), Arena::TeamColor[Team], 1.4f);
		if (C) C->PlayCastAnim(true);
		break;
	}
	case ArenaCast::UltRelease:
	{
		const bool bRip = PS && PS->Op == EArenaOp::Riptide;
		if (bRip) { Burst(Pos, 60, 1400.f, Water, 14.f, 0.9f, 2000.f, EFxShape::Sphere, 0.9f); RingWave(Pos, 700.f, Foam, 0.5f, 16.f); ArenaAudio::Play(this, EArenaCue::WaveRelease, Pos); }
		else { Burst(Pos + FVector(0, 0, 100), 40, 1200.f, Coin, 10.f, 1.2f, 2200.f, EFxShape::Coin, 0.9f); for (int32 i = 0; i < 3; i++) Flash(Pos + FVector(0, 0, 100 + i * 40), Gold, 60000.f, 900.f, 0.3f + i * 0.1f); ArenaAudio::Play(this, EArenaCue::Chime, Pos); }
		if (FVector::Dist(Pos, GetWorld()->GetFirstPlayerController() && GetWorld()->GetFirstPlayerController()->GetPawn() ? GetWorld()->GetFirstPlayerController()->GetPawn()->GetActorLocation() : FVector(1e6)) < 1400.f) AddTrauma(0.4f);
		break;
	}
	case ArenaCast::Spawn:
		for (int32 i = 0; i < 24; i++) Particle(Pos + FVector(FMath::FRandRange(-50, 50), FMath::FRandRange(-50, 50), -90), FVector(0, 0, FMath::FRandRange(500, 1100)), Arena::TeamColor[Team], 9.f, 0.6f, 0, 1.f, EFxShape::Star, true);
		RingWave(Pos - FVector(0, 0, 85), 260.f, Arena::TeamColor[Team], 0.4f, 8.f);
		if (bMine) ArenaAudio::Play(this, EArenaCue::Respawn);
		if (C) C->PlayRespawn();
		break;
	case ArenaCast::Jump:
		for (int32 i = 0; i < 6; i++) Particle(Pos - FVector(0, 0, 88), FMath::VRand() * 150.f * FVector(1, 1, 0.2f), FLinearColor(0.9f, 0.85f, 0.75f), 10.f, 0.35f, 0, 3.f, EFxShape::Sphere, false);
		if (!bMine) ArenaAudio::Play(this, EArenaCue::Jump, Pos, 1.f, 0.6f);
		break;
	case ArenaCast::Land:
	{
		const float Pow = FMath::Clamp(PhaseIdx / 1200.f, 0.2f, 1.5f);
		for (int32 i = 0; i < (int32)(10 * Pow); i++) { const float A = FMath::FRandRange(0, 2 * PI); Particle(Pos - FVector(0, 0, 88), FVector(FMath::Cos(A), FMath::Sin(A), 0.15f) * 420.f * Pow, FLinearColor(0.92f, 0.88f, 0.78f), 12.f, 0.45f, 0, 3.f, EFxShape::Sphere, false); }
		if (Pow > 0.9f) RingWave(Pos - FVector(0, 0, 85), 300.f * Pow, Foam, 0.3f, 7.f);
		ArenaAudio::Play(this, EArenaCue::Land, Pos, 1.f, FMath::Min(1.f, Pow));
		if (bMine) AddTrauma(Pow * 0.18f);
		if (C) C->PlayLand(Pow);
		break;
	}
	}
}

void AArenaFx::OnBump(const FVector& Pos, int32 PlayerId, float Power)
{
	if (const AArenaGameState* GS = GetWorld()->GetGameState<AArenaGameState>())
		for (const TWeakObjectPtr<ABumperActor>& B : GS->Bumpers)
			if (B.IsValid() && FVector::Dist2D(B->GetActorLocation(), Pos) < 200.f) B->Pulse(Power);
	Burst(Pos + FVector(0, 0, 90), 30, 1200.f, Gold, 9.f, 0.45f, 800.f, EFxShape::Star, 0.7f);
	RingWave(Pos + FVector(0, 0, 20), 380.f + Power * 0.2f, FLinearColor(1.f, 0.4f, 0.3f), 0.3f, 10.f);
	Flash(Pos + FVector(0, 0, 120), Gold, 60000.f, 900.f, 0.2f);
	ArenaAudio::Play(this, EArenaCue::Boing, Pos, 0.9f + FMath::Min(Power, 1000.f) / 2500.f);
	if (PlayerId == MyId()) { AddTrauma(0.35f); FovKick = FMath::Min(FovKick - 8.f, 0.f); }
	if (AArenaCharacter* C = Char(PlayerId)) C->PlayLaunch();
}

void AArenaFx::OnPinHit(const FVector& Pos, int32 VictimId, bool bDamage)
{
	Burst(Pos, bDamage ? 30 : 10, 1200.f, Gold, 10.f, 0.4f, 400.f, EFxShape::Star, 0.4f);
	RingWave(Pos, 300.f, White, 0.25f, 8.f);
	Flash(Pos, FLinearColor(1.f, 0.95f, 0.7f), 80000.f, 900.f, 0.15f);
	ArenaAudio::Play(this, EArenaCue::PinballHit, Pos);
	ArenaAudio::Play(this, EArenaCue::Chime, Pos, FMath::FRandRange(0.9f, 1.3f));
	if (VictimId == MyId()) AddTrauma(0.55f);
	for (TActorIterator<APinballActor> It(GetWorld()); It; ++It) if (FVector::Dist(It->GetActorLocation(), Pos) < 250.f) It->Flash();
}

void AArenaFx::OnSplash(const FVector& Pos, float Size, uint8 Kind)
{
	switch (Kind)
	{
	case 0: // wave crashes into a wall
		Burst(Pos + FVector(0, 0, 120), 70, 1500.f * Size, Foam, 14.f, 1.0f, 2200.f, EFxShape::Sphere, 0.85f);
		Burst(Pos + FVector(0, 0, 60), 30, 900.f, Water, 10.f, 0.8f, 2000.f, EFxShape::Sphere, 0.6f);
		RingWave(Pos, 600.f, Foam, 0.5f, 14.f);
		ArenaAudio::Play(this, EArenaCue::WaveCrash, Pos); AddTrauma(0.15f);
		break;
	case 2: // pinball drains
		Burst(Pos, 36, 1000.f, White, 10.f, 0.5f, 0, EFxShape::Star, 0.3f);
		Flash(Pos, White, 50000.f, 800.f, 0.2f);
		ArenaAudio::Play(this, EArenaCue::Chime, Pos, 0.7f);
		break;
	case 3: // pinball rings a wall
		Burst(Pos, 10, 700.f, FLinearColor(1.f, 0.95f, 0.7f), 6.f, 0.25f, 0, EFxShape::Star, 0.3f);
		ArenaAudio::Play(this, EArenaCue::Chime, Pos, FMath::FRandRange(1.1f, 1.5f), 0.6f);
		break;
	default:
		Burst(Pos, (int32)(20 * Size), 700.f * Size, Water, 9.f, 0.6f, 1800.f, EFxShape::Sphere, 0.8f);
		break;
	}
}

void AArenaFx::OnAnnounce(uint8 What, int32 Team)
{
	const int32 Mine = MyTeam();
	switch (What)
	{
	case ArenaAnnounce::Unlock: ShowBanner(TEXT("POINT UNLOCKED"), TEXT("Stand in the ring to capture"), Gold); ArenaAudio::Play(this, EArenaCue::Unlock); break;
	case ArenaAnnounce::Captured:
		ShowBanner(FString::Printf(TEXT("%s CAPTURED THE POINT"), Arena::TeamName[FMath::Clamp(Team, 0, 1)]), Mine < 0 ? TEXT("") : Team == Mine ? TEXT("Hold it!") : TEXT("Take it back!"), Arena::TeamColor[FMath::Clamp(Team, 0, 1)]);
		ArenaAudio::Play(this, Team == Mine || Mine < 0 ? EArenaCue::CapOurs : EArenaCue::CapTheirs);
		RingWave(ArenaMap::CapturePos, 900.f, Arena::TeamColor[FMath::Clamp(Team, 0, 1)], 0.8f, 20.f);
		break;
	case ArenaAnnounce::Overtime: ShowBanner(TEXT("OVERTIME"), TEXT("Stay on the point to keep the match alive"), FLinearColor(0.85f, 0.66f, 0.23f), 2.6f); ArenaAudio::Play(this, EArenaCue::Overtime); break;
	case ArenaAnnounce::Go: ShowBanner(TEXT("GO!"), TEXT("Capture the point"), White, 1.2f); ArenaAudio::Play(this, EArenaCue::Go); break;
	case ArenaAnnounce::End: ArenaAudio::Play(this, Mine < 0 || Team == Mine ? EArenaCue::Win : EArenaCue::Lose); break;
	}
}

// ------------------------------------------------------------------ tick
void AArenaFx::Tick(float Dt)
{
	Super::Tick(Dt);
	UWorld* W = GetWorld();
	// particles: pop in fast, shrink out, spin, fall
	for (FFxParticle& X : Parts)
	{
		if (!X.bLive) continue;
		X.Age += Dt;
		if (X.Age >= X.Life) { X.bLive = false; X.C->SetVisibility(false); continue; }
		X.V.Z -= X.Grav * Dt;
		X.V *= FMath::Max(0.f, 1.f - X.Drag * Dt);
		X.P += X.V * Dt;
		const float T = X.Age / X.Life;
		const float S = X.bGrow ? FMath::Sin(FMath::Min(1.f, T * 1.5f) * PI * 0.5f) * (1 - T * T) * 1.6f : (T < 0.12f ? T / 0.12f * 1.25f : 1.25f * (1 - (T - 0.12f) / 0.88f));
		const float R = X.Size * 2.f / 100.f * FMath::Max(0.f, S);
		FVector Scale(R);
		if (X.Shape == EFxShape::Disc) Scale.Z = R * 0.05f;
		else if (X.Shape == EFxShape::Coin) Scale.Z = R * 0.25f;
		else if (X.Shape == EFxShape::Star) Scale = FVector(R * 0.35f, R * 0.35f, R * 1.3f);
		X.C->SetWorldLocation(X.P);
		X.C->SetWorldScale3D(Scale);
		if (X.Shape == EFxShape::Star || X.Shape == EFxShape::Cube || X.Shape == EFxShape::Coin) X.C->AddWorldRotation(FRotator(X.Spin.X * Dt, X.Spin.Y * Dt, X.Spin.Z * Dt));
	}
	for (FFxLight& L : Lights)
	{
		if (!L.bLive) continue;
		L.Age += Dt;
		if (L.Age >= L.Life) { L.bLive = false; L.L->SetIntensity(0); L.L->SetVisibility(false); continue; }
		L.L->SetIntensity(L.Peak * FMath::Square(1.f - L.Age / L.Life));
	}
	// shot visuals: ballistic twin of the server sim, bounce on walls, spinning coins, sparkling trails
	for (int32 i = Shots.Num() - 1; i >= 0; i--)
	{
		FFxShot& S = Shots[i];
		S.Life -= Dt;
		if (S.Life <= -0.3f) { KillShot(i); continue; }
		S.V.Z -= S.Grav * Dt;
		const FVector Next = S.P + S.V * Dt;
		FHitResult H; FCollisionQueryParams Q; Q.bTraceComplex = false;
		if (W->LineTraceSingleByChannel(H, S.P, Next, ECC_Visibility, Q) && !(H.GetActor() && H.GetActor()->IsA<APawn>()))
		{
			if (S.Bounces > 0) { S.Bounces--; S.V = (S.V - 2.f * FVector::DotProduct(S.V, H.ImpactNormal) * H.ImpactNormal) * 0.92f; S.P = H.ImpactPoint + H.ImpactNormal * 4.f; }
			else { S.P = H.ImpactPoint; S.V = FVector::ZeroVector; S.Grav = 0; }
		}
		else S.P = Next;
		if (S.Core) { S.Core->SetWorldLocation(S.P); S.Core->AddWorldRotation(FRotator(0, Dt * 900.f, Dt * 500.f)); }
		if (S.Halo) S.Halo->SetWorldLocation(S.P);
		S.TrailT -= Dt;
		if (S.TrailT <= 0 && !S.V.IsNearlyZero())
		{
			S.TrailT = 0.012f;
			Particle(S.P - S.V * 0.008f, FMath::VRand() * 30.f, S.Kind == 0 ? (FMath::RandBool() ? Water : Foam) : (FMath::RandBool() ? Coin : White), S.Kind == 0 ? 9.f : 6.f, 0.22f, S.Kind == 0 ? 300.f : 0.f, 0, S.Kind == 0 ? EFxShape::Sphere : EFxShape::Star, true);
		}
	}
	for (int32 i = Numbers.Num() - 1; i >= 0; i--)
	{
		FDamageNumber& N = Numbers[i]; N.Age += Dt; N.Pos += N.Vel * Dt; N.Vel.Z -= 700.f * Dt;
		if (N.Age > 0.95f) Numbers.RemoveAt(i);
	}
	for (FFeedLine& L : Feed) L.Age += Dt;
	Feed.RemoveAll([](const FFeedLine& L) { return L.Age > 6.f; });
	HitmarkerT += Dt; BannerT += Dt; StampT += Dt; ScreenFlashT += Dt; HurtT += Dt;
	if (HitmarkerT > 0.4f) HitmarkerKill = 0;
	ComboT -= Dt; if (ComboT <= 0) Combo = 0;
	Trauma = FMath::Max(0.f, Trauma - Dt * 1.8f);
	FovKick = FMath::FInterpTo(FovKick, 0.f, Dt, 9.f);
}
