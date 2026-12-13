#include "ArenaWorld.h"
#include "ArenaMap.h"
#include "ArenaTypes.h"
#include "ArenaGameState.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Engine/DirectionalLight.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Kismet/GameplayStatics.h"

namespace
{
	FLinearColor Hex(uint32 H) { return FLinearColor(FColor((H >> 16) & 255, (H >> 8) & 255, H & 255)); }

	// faded seaside palette: cream signage, faded teal tiles, copper, burgundy shadows, navy
	FLinearColor KindColor(const FArenaSolid& S)
	{
		const FName K = S.Kind;
		const bool Odd = (S.N & 1) != 0;
		if (K == "deck") return Hex(0xd8cbb0);
		if (K == "poolfloor") return Hex(0x5fa8a8);
		if (K == "poolramp") return Hex(0x77bcb6);
		if (K == "island") return Hex(0x2f8590);
		if (K == "islandtier") return Hex(0x3f9aa3);
		if (K == "poolstep") return Hex(0xd9e2da);
		if (K == "wallW" || K == "wallE" || K == "wallN") return Hex(0xe8dcc2);
		if (K == "seawall") return Hex(0xcfc3a5);
		if (K == "balcony") return Hex(0x2d416f);
		if (K == "springboard") return Hex(0xf3e6c4);
		if (K == "rail" || K == "pillar" || K == "scorepost") return Hex(0xb87333);
		if (K == "stairs") return Hex(0xa39684);
		if (K == "lockers") return Odd ? Hex(0x3f8f99) : Hex(0x2f6f78);
		if (K == "arcadewall" || K == "lintel") return Hex(0x8e3a3c);
		if (K == "fence") return Odd ? Hex(0xe8dcc2) : Hex(0xd6453c);
		if (K == "booth") return Hex(0xd9a441);
		if (K == "cabinet" || K == "cabinetrow") return S.N % 3 == 0 ? Hex(0x2a3c7a) : S.N % 3 == 1 ? Hex(0x7a2a5a) : Hex(0x2a6a5a);
		if (K == "airhockey" || K == "pintable" || K == "claw") return Hex(0xe0b040);
		if (K == "cabin") return S.N % 3 == 0 ? Hex(0xd6453c) : S.N % 3 == 1 ? Hex(0x2fa3a8) : Hex(0xe9b949);
		if (K == "showers") return Hex(0xbfd8d6);
		if (K == "bench" || K == "crate" || K == "deckchairs") return Hex(0x9b6a43);
		if (K == "hutwall" || K == "hutlintel") return S.X0 < 0 ? Hex(0x4f7fc0) : Hex(0xc0584f);
		if (K == "hutroof") return Hex(0x3a2f3c);
		if (K == "gate") return S.Gate == 0 ? Arena::TeamColor[0] : Arena::TeamColor[1];
		if (K == "lifeguard") return Hex(0xf0ece0);
		if (K == "planter") return Hex(0x5b8a3c);
		if (K == "startblock") return Hex(0xf3e6c4);
		if (K == "kiosk") return Hex(0xd6453c);
		return Hex(0xc8bca0);
	}
}

AArenaWorld::AArenaWorld()
{
	PrimaryActorTick.bCanEverTick = true;
	bReplicates = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

AArenaWorld* AArenaWorld::Get(const UObject* WorldContext)
{
	UWorld* W = WorldContext ? WorldContext->GetWorld() : nullptr;
	if (!W) return nullptr;
	for (TActorIterator<AArenaWorld> It(W); It; ++It) return *It;
	return nullptr;
}

UStaticMesh* AArenaWorld::Cube() { static TWeakObjectPtr<UStaticMesh> M; if (!M.IsValid()) M = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube")); return M.Get(); }
UStaticMesh* AArenaWorld::Sphere() { static TWeakObjectPtr<UStaticMesh> M; if (!M.IsValid()) M = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere")); return M.Get(); }
UStaticMesh* AArenaWorld::Cylinder() { static TWeakObjectPtr<UStaticMesh> M; if (!M.IsValid()) M = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder")); return M.Get(); }
UStaticMesh* AArenaWorld::Cone() { static TWeakObjectPtr<UStaticMesh> M; if (!M.IsValid()) M = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cone.Cone")); return M.Get(); }

UMaterialInstanceDynamic* AArenaWorld::Paint(UObject* Outer, const FLinearColor& C)
{
	static TWeakObjectPtr<UMaterialInterface> Base;
	if (!Base.IsValid()) Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(Base.Get(), Outer);
	if (M) M->SetVectorParameterValue(TEXT("Color"), C);
	return M;
}

UStaticMeshComponent* AArenaWorld::Box(const FVector& Center, const FVector& SizeCm, const FRotator& Rot, const FLinearColor& Color, bool bCollide, bool bVisible)
{
	UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this, *FString::Printf(TEXT("S%d"), NextComp++));
	C->SetStaticMesh(Cube());
	C->SetMobility(EComponentMobility::Static);
	C->SetupAttachment(RootComponent);
	C->SetRelativeLocationAndRotation(Center, Rot);
	C->SetRelativeScale3D(SizeCm / 100.f);
	if (bVisible) C->SetMaterial(0, Paint(this, Color));
	C->SetVisibility(bVisible);
	C->SetHiddenInGame(!bVisible);
	C->SetCastShadow(bVisible);
	if (bCollide) { C->SetCollisionProfileName(TEXT("BlockAll")); C->SetCanEverAffectNavigation(false); }
	else C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->RegisterComponent();
	return C;
}

void AArenaWorld::BeginPlay()
{
	Super::BeginPlay();
	BuildSolids();
	BuildDressing();
	BuildLighting();
	BuildRing();
}

void AArenaWorld::BuildSolids()
{
	for (const FArenaSolid& S : ArenaMap::Solids())
	{
		const FLinearColor Col = KindColor(S);
		const bool bTallWall = S.Kind == "wallW" || S.Kind == "wallE" || S.Kind == "wallN" || S.Kind == "skywall";
		const bool bHiddenArt = S.Kind == "glassroof" || S.Kind == "skywall" || S.Kind == "gate";
		UStaticMeshComponent* C = nullptr;
		if (!S.bSlope)
		{
			const FVector A = ArenaMap::ToUE(S.X0, S.Y0, S.Z1), B = ArenaMap::ToUE(S.X1, S.Y1, S.Z0);
			const FVector Center = (A + B) * 0.5f, Size = (B - A).GetAbs();
			C = Box(Center, Size, FRotator::ZeroRotator, Col, true, !bTallWall && !bHiddenArt);
			if (bTallWall && S.Kind != "skywall")
			{
				// perimeter walls are tall for collision but only drawn to shoulder height so the sea and sky read
				const float VisH = 260.f;
				Box(FVector(Center.X, Center.Y, A.Z + VisH * 0.5f), FVector(Size.X, Size.Y, VisH), FRotator::ZeroRotator, Col, false, true);
				Box(FVector(Center.X, Center.Y, A.Z + VisH + 10.f), FVector(Size.X + 20.f, Size.Y + 20.f, 20.f), FRotator::ZeroRotator, Hex(0xb87333), false, true);
			}
			if (S.Kind == "gate")
			{
				// gate art: a team-coloured frame and turnstile bars (the blocker itself is invisible)
				const FVector Lo = ArenaMap::ToUE(S.X0, S.Y0, S.Z1), Hi = ArenaMap::ToUE(S.X1, S.Y1, S.Z0);
				const bool bAlongY = Size.Y > Size.X;
				for (int32 i = 0; i < 4; i++)
				{
					const float F = (i + 0.5f) / 4.f;
					const FVector P = bAlongY ? FVector(Center.X, FMath::Lerp(Lo.Y, Hi.Y, F), Lo.Z + 50.f) : FVector(FMath::Lerp(Lo.X, Hi.X, F), Center.Y, Lo.Z + 50.f);
					Box(P, bAlongY ? FVector(6, 70, 6) : FVector(70, 6, 6), FRotator::ZeroRotator, Col, false, true);
				}
				Box(FVector(Center.X, Center.Y, Hi.Z - 8.f), FVector(bAlongY ? 10.f : Size.X, bAlongY ? Size.Y : 10.f, 16.f), FRotator::ZeroRotator, Col, false, true);
			}
		}
		else
		{
			// sloped top: a slab whose upper face is the slope, plus stepped fill underneath
			const float Th = 100.f;
			FVector P0, P1; float Width;
			if (S.bSlopeX)
			{
				const float Zc = (S.Z0 + S.Z1) * 0.5f;
				P0 = ArenaMap::ToUE(S.X0, S.SlopeA, Zc); P1 = ArenaMap::ToUE(S.X1, S.SlopeB, Zc); Width = (S.Z1 - S.Z0) * 100.f;
			}
			else
			{
				const float Xc = (S.X0 + S.X1) * 0.5f;
				P0 = ArenaMap::ToUE(Xc, S.SlopeA, S.Z0); P1 = ArenaMap::ToUE(Xc, S.SlopeB, S.Z1); Width = (S.X1 - S.X0) * 100.f;
			}
			const FVector D = (P1 - P0).GetSafeNormal();
			const FVector N = (FVector::UpVector - D * FVector::DotProduct(FVector::UpVector, D)).GetSafeNormal();
			const FRotator R = FRotationMatrix::MakeFromXZ(D, N).Rotator();
			const float L = FVector::Dist(P0, P1);
			C = Box((P0 + P1) * 0.5f - N * Th * 0.5f, FVector(L, Width, Th), R, Col, true, true);
			const int32 Steps = 10;
			for (int32 i = 0; i < Steps; i++)
			{
				const float Ta = (float)i / Steps, Tb = (float)(i + 1) / Steps;
				const FVector A = FMath::Lerp(P0, P1, Ta), B = FMath::Lerp(P0, P1, Tb);
				const float Top = FMath::Min(A.Z, B.Z) - 40.f, Bot = S.Y0 * 100.f;
				if (Top - Bot < 10.f) continue;
				FVector Ctr = (A + B) * 0.5f; Ctr.Z = (Top + Bot) * 0.5f;
				const FVector Span = (B - A).GetAbs();
				const FVector Size = S.bSlopeX ? FVector(Width, FMath::Max(Span.Y, 1.f) + 1.f, Top - Bot) : FVector(FMath::Max(Span.X, 1.f) + 1.f, Width, Top - Bot);
				Box(Ctr, Size, FRotator::ZeroRotator, Col * 0.8f, true, true);
			}
		}
		if (!C) continue;
		if (S.bNoCam) C->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
		if (S.bRail) C->SetCollisionResponseToChannel(ECC_Visibility, ECR_Ignore);
		if (S.Gate == 0) Gates0.Add(C); else if (S.Gate == 1) Gates1.Add(C);
	}
}

void AArenaWorld::BuildDressing()
{
	// the sea to the north, beach to the south, lane lines and the springboard tip
	Box(FVector(2350.f + 15000.f, 0, -120.f), FVector(30000.f, 60000.f, 100.f), FRotator::ZeroRotator, Hex(0x2f8fa0), false, true);
	Box(FVector(-3060.f - 4000.f, 0, -60.f), FVector(8000.f, 60000.f, 100.f), FRotator::ZeroRotator, Hex(0xe3cf9c), false, true);
	for (int32 i = -3; i <= 3; i++)
	{
		if (i == 0) continue;
		const float Y = i * 257.f;
		// faded lane stripes on the pool floor and ramp
		Box(FVector(900.f, Y, -239.f), FVector(1350.f, 22.f, 4.f), FRotator::ZeroRotator, Hex(0x2a5f72), false, true);
	}
	// lane ropes sagging across the shallow end (visual only)
	for (int32 i = -2; i <= 2; i++)
	{
		const float Y = i * 300.f;
		for (int32 k = 0; k < 14; k++)
		{
			const float X = -1350.f + k * 100.f;
			UStaticMeshComponent* C = Box(FVector(X, Y, 30.f - FMath::Sin(k / 13.f * PI) * 12.f), FVector(14, 14, 14), FRotator::ZeroRotator, (k & 1) ? Hex(0xd6453c) : Hex(0xf3e6c4), false, true);
			C->SetStaticMesh(Sphere());
		}
	}
	// beach-hut stripes and striped awnings over the cabins
	for (int32 i = 0; i < 8; i++)
	{
		const float X = -1000.f + i * 330.f;
		Box(FVector(X, 2860.f, 300.f), FVector(240.f, 150.f, 12.f), FRotator(0, 0, -12.f), (i & 1) ? Hex(0xd6453c) : Hex(0xf3e6c4), false, true);
	}
	// scoreboard frame between the posts
	Box(FVector(-2860.f, 0, 760.f), FVector(30.f, 900.f, 360.f), FRotator::ZeroRotator, Hex(0x1f2747), false, true);
	Box(FVector(-2840.f, 0, 960.f), FVector(20.f, 960.f, 40.f), FRotator::ZeroRotator, Hex(0xb87333), false, true);
}

void AArenaWorld::BuildLighting()
{
	UWorld* W = GetWorld();
	FActorSpawnParameters P; P.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	// late-afternoon sun from the south-west so the north balcony faces into warm light
	if (ADirectionalLight* Sun = W->SpawnActor<ADirectionalLight>(FVector(0, 0, 3000.f), FRotator(-32.f, 35.f, 0), P))
	{
		Sun->GetRootComponent()->SetMobility(EComponentMobility::Movable);
		UDirectionalLightComponent* L = Cast<UDirectionalLightComponent>(Sun->GetLightComponent());
		L->SetIntensity(6.5f);
		L->SetLightColor(FLinearColor(1.0f, 0.86f, 0.68f));
		L->SetAtmosphereSunLight(true);
		L->SetCastShadows(true);
	}
	AActor* SkyA = W->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, P);
	if (SkyA)
	{
		USceneComponent* R = NewObject<USceneComponent>(SkyA, TEXT("Root")); SkyA->SetRootComponent(R); R->RegisterComponent();
		USkyAtmosphereComponent* Atm = NewObject<USkyAtmosphereComponent>(SkyA, TEXT("Atmosphere"));
		Atm->SetupAttachment(R); Atm->RegisterComponent();
		UExponentialHeightFogComponent* Fog = NewObject<UExponentialHeightFogComponent>(SkyA, TEXT("Fog"));
		Fog->SetupAttachment(R); Fog->SetFogDensity(0.004f); Fog->SetFogInscatteringColor(FLinearColor(0.9f, 0.62f, 0.5f)); Fog->RegisterComponent();
		USkyLightComponent* Sky = NewObject<USkyLightComponent>(SkyA, TEXT("SkyLight"));
		Sky->SetupAttachment(R); Sky->SetMobility(EComponentMobility::Movable);
		Sky->bRealTimeCapture = true;
		Sky->SetIntensity(1.4f);
		Sky->RegisterComponent();
		Sky->RecaptureSky();
	}
}

void AArenaWorld::BuildRing()
{
	const int32 Segs = 48;
	for (int32 i = 0; i < Segs; i++)
	{
		const float A = (float)i / Segs * 2.f * PI;
		const FVector2D Off(FMath::Cos(A) * ArenaMap::CaptureR, FMath::Sin(A) * ArenaMap::CaptureR);
		const float AX = -(ArenaMap::CapturePos.X + Off.X) / 100.f; // back to arena z
		const float AXx = (ArenaMap::CapturePos.Y + Off.Y) / 100.f;
		const float G = ArenaMap::GroundAt(AXx, AX, 0.6f) * 100.f;
		const FVector P(ArenaMap::CapturePos.X + Off.X, ArenaMap::CapturePos.Y + Off.Y, G + 4.f);
		UStaticMeshComponent* C = Box(P, FVector(10.f, 2.f * PI * ArenaMap::CaptureR / Segs * 0.8f, 8.f), FRotator(0, FMath::RadiansToDegrees(A), 0), FLinearColor::White, false, true);
		C->SetCastShadow(false);
		UMaterialInstanceDynamic* M = Cast<UMaterialInstanceDynamic>(C->GetMaterial(0));
		RingMats.Add(M); RingSegs.Add(C);
	}
}

void AArenaWorld::Tick(float Dt)
{
	Super::Tick(Dt);
	Time += Dt;
	const AArenaGameState* GS = GetWorld()->GetGameState<AArenaGameState>();
	if (!GS) return;
	const bool bUnlocked = GS->UnlockLeft <= 0.f;
	const bool bContest = GS->N0 > 0 && GS->N1 > 0;
	const FLinearColor Gold(1.f, 0.75f, 0.2f), Idle(0.55f, 0.52f, 0.42f);
	for (int32 i = 0; i < RingMats.Num(); i++)
	{
		if (!RingMats[i]) continue;
		FLinearColor C;
		if (!bUnlocked) C = Idle;
		else if (bContest) C = ((i / 4) & 1) ? Arena::TeamColor[0] : Arena::TeamColor[1];
		else if (GS->PointOwner >= 0) C = Arena::TeamColor[GS->PointOwner];
		else C = Gold;
		// capture progress sweeps round the ring in the capturing team's colour
		if (bUnlocked && GS->CapTeam >= 0 && (float)i / RingMats.Num() < GS->CapProg) C = Arena::TeamColor[GS->CapTeam] * 1.6f;
		const float Pulse = GS->bOvertime ? 0.7f + 0.5f * FMath::Abs(FMath::Sin(Time * 9.f)) : 0.9f + 0.1f * FMath::Sin(Time * 2.2f);
		RingMats[i]->SetVectorParameterValue(TEXT("Color"), C * Pulse);
	}
}
