#include "ArenaEntities.h"
#include "ArenaTypes.h"
#include "ArenaGameState.h"
#include "ArenaWorld.h"
#include "ArenaFx.h"
#include "ArenaCharacter.h"
#include "ArenaGameMode.h"
#include "Components/StaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Net/UnrealNetwork.h"
#include "Engine/World.h"
#include "EngineUtils.h"

namespace
{
	AArenaGameState* GSOf(const AActor* A) { return A->GetWorld() ? A->GetWorld()->GetGameState<AArenaGameState>() : nullptr; }
	float NowOf(const AActor* A) { const AArenaGameState* GS = GSOf(A); return GS ? GS->Now() : A->GetWorld()->GetTimeSeconds(); }

	UStaticMeshComponent* Part(AActor* Owner, USceneComponent* Parent, UStaticMesh* Mesh, const FVector& Loc, const FVector& Scale, const FRotator& Rot, const FLinearColor& C, bool bGlow, float Glow = 1.f)
	{
		UStaticMeshComponent* M = NewObject<UStaticMeshComponent>(Owner);
		M->SetStaticMesh(Mesh);
		M->SetupAttachment(Parent);
		M->SetRelativeLocationAndRotation(Loc, Rot);
		M->SetRelativeScale3D(Scale);
		M->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		M->SetMaterial(0, bGlow ? AArenaFx::GlowMat(Owner, C, Glow) : AArenaWorld::Paint(Owner, C));
		M->SetCastShadow(!bGlow);
		M->RegisterComponent();
		return M;
	}

	const FLinearColor Foam(0.95f, 1.f, 0.98f), Teal(0.12f, 0.75f, 0.8f), Deep(0.03f, 0.35f, 0.5f), Cream(0.95f, 0.88f, 0.72f), Copper(0.72f, 0.42f, 0.2f), Chrome(0.85f, 0.86f, 0.9f);
}

// ======================================================================== Slipstream
AStreamActor::AStreamActor()
{
	PrimaryActorTick.bCanEverTick = true;
	bReplicates = true; bAlwaysRelevant = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

void AStreamActor::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(AStreamActor, Points); DOREPLIFETIME(AStreamActor, Team); DOREPLIFETIME(AStreamActor, T0); DOREPLIFETIME(AStreamActor, T1);
}

void AStreamActor::BeginPlay()
{
	Super::BeginPlay();
	if (AArenaGameState* GS = GSOf(this)) GS->Streams.Add(this);
	if (Points.Num() >= 2) BuildVisual();
}
void AStreamActor::EndPlay(const EEndPlayReason::Type R)
{
	if (AArenaGameState* GS = GSOf(this)) GS->Streams.Remove(this);
	Super::EndPlay(R);
}
void AStreamActor::OnRep_Points() { if (!bBuilt && Points.Num() >= 2 && HasActorBegunPlay()) BuildVisual(); }

bool AStreamActor::Probe(const FVector& Feet, FStreamProbe& Out) const
{
	const int32 N = Points.Num();
	float Best = 1e9f;
	for (int32 i = 0; i < N - 1; i++)
	{
		const FVector A = Points[i], B = Points[i + 1];
		const FVector2D E(B.X - A.X, B.Y - A.Y);
		const float L2 = E.SizeSquared();
		if (L2 < 1.f) continue;
		float T = ((Feet.X - A.X) * E.X + (Feet.Y - A.Y) * E.Y) / L2;
		if (i == N - 2 && T > 1.f) continue; // released off the end
		if (T < 0.f) { if (i > 0) continue; T = 0.f; }
		T = FMath::Min(T, 1.f);
		const FVector2D C(A.X + E.X * T, A.Y + E.Y * T);
		const float D = FVector2D::Distance(C, FVector2D(Feet.X, Feet.Y));
		if (D < Best)
		{
			Best = D; const float L = FMath::Sqrt(L2);
			Out.Dist = D; Out.Tangent = FVector(E.X / L, E.Y / L, 0); Out.ToCentre = FVector(C.X - Feet.X, C.Y - Feet.Y, 0);
			Out.Z = FMath::Lerp(A.Z, B.Z, T);
		}
	}
	return Best < 1e8f;
}

void AStreamActor::BuildVisual()
{
	bBuilt = true;
	if (GetNetMode() == NM_DedicatedServer) return;
	UStaticMesh* Cube = AArenaWorld::Cube(); UStaticMesh* Cone = AArenaWorld::Cone(); UStaticMesh* Sph = AArenaWorld::Sphere();
	const FLinearColor TeamTint = Arena::TeamColor[Team];
	Cum.Reset(); Cum.Add(0); Len = 0;
	for (int32 i = 0; i < Points.Num() - 1; i++)
	{
		const FVector A = Points[i], B = Points[i + 1];
		const float L = FVector::Dist2D(A, B); Len += L; Cum.Add(Len);
		if (L < 1.f) continue;
		const FVector Mid = (A + B) * 0.5f; const FRotator R = (B - A).Rotation();
		// layered channel: deep water core, glossy surface, foam edges, team-coloured piping
		Part(this, RootComponent, Cube, Mid - GetActorLocation() + FVector(0, 0, 3), FVector(L / 100.f + 0.1f, Arena::StreamHalfW * 1.6f / 100.f, 0.03f), R, Deep, true, 0.6f);
		Part(this, RootComponent, Cube, Mid - GetActorLocation() + FVector(0, 0, 6), FVector(L / 100.f + 0.1f, Arena::StreamHalfW * 1.1f / 100.f, 0.02f), R, Teal, true, 1.4f);
		for (float Side : { -1.f, 1.f })
		{
			const FVector Off = FRotationMatrix(R).GetUnitAxis(EAxis::Y) * Side * Arena::StreamHalfW * 0.85f;
			Part(this, RootComponent, Cube, Mid - GetActorLocation() + Off + FVector(0, 0, 9), FVector(L / 100.f + 0.12f, 0.16f, 0.05f), R, Foam, true, 2.0f);
			Part(this, RootComponent, Cube, Mid - GetActorLocation() + Off * 1.12f + FVector(0, 0, 7), FVector(L / 100.f + 0.12f, 0.05f, 0.04f), R, TeamTint, true, 2.5f);
		}
	}
	// flowing chevrons: anyone can read which way it carries you
	const int32 NC = FMath::Clamp((int32)(Len / 90.f), 3, 40);
	for (int32 i = 0; i < NC; i++)
	{
		UStaticMeshComponent* C = Part(this, RootComponent, Cone, FVector::ZeroVector, FVector(0.5f, 0.5f, 0.12f), FRotator::ZeroRotator, Foam, true, 3.0f);
		Chevrons.Add(C);
	}
	// bubbles strung along the bed
	for (int32 i = 0; i < Points.Num(); i += 2)
		Part(this, RootComponent, Sph, Points[i] - GetActorLocation() + FVector(FMath::FRandRange(-40, 40), FMath::FRandRange(-40, 40), 10), FVector(0.08f), FRotator::ZeroRotator, Foam, true, 2.f);
}

void AStreamActor::Tick(float Dt)
{
	Super::Tick(Dt);
	const float Now = NowOf(this);
	if (HasAuthority() && Now > T1) { Destroy(); return; }
	if (GetNetMode() == NM_DedicatedServer || !bBuilt || Len <= 0) return;
	Anim += Dt;
	const float Fade = FMath::Clamp(FMath::Min((Now - T0) * 3.f, (T1 - Now) * 1.5f), 0.f, 1.f);
	// slide the chevrons along the polyline at the current's speed
	for (int32 c = 0; c < Chevrons.Num(); c++)
	{
		const float D = FMath::Fmod(Anim * Arena::StreamSpeed * 0.5f + c * Len / Chevrons.Num(), Len);
		int32 Seg = 0; while (Seg < Cum.Num() - 2 && Cum[Seg + 1] < D) Seg++;
		const float T = (D - Cum[Seg]) / FMath::Max(1.f, Cum[Seg + 1] - Cum[Seg]);
		const FVector P = FMath::Lerp((FVector)Points[Seg], (FVector)Points[Seg + 1], T);
		const FVector Dir = ((FVector)Points[Seg + 1] - (FVector)Points[Seg]).GetSafeNormal2D();
		Chevrons[c]->SetWorldLocationAndRotation(P + FVector(0, 0, 14), FRotationMatrix::MakeFromZX(Dir, FVector::UpVector).Rotator());
		Chevrons[c]->SetRelativeScale3D(FVector(0.55f, 0.55f, 0.14f) * Fade);
	}
	// spray off the edges and a churning mouth at the end
	if (AArenaFx* Fx = AArenaFx::Get(this))
	{
		if (FMath::FRand() < Dt * 30.f * Fade && Points.Num() > 1)
		{
			const int32 i = FMath::RandRange(0, Points.Num() - 2);
			const FVector P = FMath::Lerp((FVector)Points[i], (FVector)Points[i + 1], FMath::FRand());
			const FVector Dir = ((FVector)Points[i + 1] - (FVector)Points[i]).GetSafeNormal2D();
			const FVector Side = FVector(-Dir.Y, Dir.X, 0) * (FMath::RandBool() ? 1.f : -1.f);
			Fx->Particle(P + Side * Arena::StreamHalfW * 0.8f + FVector(0, 0, 10), Side * 180.f + Dir * 400.f + FVector(0, 0, FMath::FRandRange(180, 420)), Foam, 9.f, 0.5f, 1600.f, 0.5f, EFxShape::Sphere, true);
		}
		if (FMath::FRand() < Dt * 14.f * Fade)
		{
			const FVector End = Points.Last();
			Fx->Particle(End + FVector(0, 0, 20), FMath::VRand() * 200.f + FVector(0, 0, 350), Teal, 12.f, 0.6f, 1400.f, 0.6f, EFxShape::Sphere, true);
		}
	}
}

// ======================================================================== Bumper
ABumperActor::ABumperActor()
{
	PrimaryActorTick.bCanEverTick = true;
	bReplicates = true; bAlwaysRelevant = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}
void ABumperActor::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(ABumperActor, Team); DOREPLIFETIME(ABumperActor, OwnerId); DOREPLIFETIME(ABumperActor, Dir); DOREPLIFETIME(ABumperActor, T1);
}

void ABumperActor::BeginPlay()
{
	Super::BeginPlay();
	if (AArenaGameState* GS = GSOf(this)) GS->Bumpers.Add(this);
	if (GetNetMode() == NM_DedicatedServer) return;
	UStaticMesh* Cyl = AArenaWorld::Cylinder(); UStaticMesh* Sph = AArenaWorld::Sphere(); UStaticMesh* Cone = AArenaWorld::Cone(); UStaticMesh* Cube = AArenaWorld::Cube();
	const float R = Arena::BumperR;
	// heavy copper base plate with rivets
	Base = Part(this, RootComponent, Cyl, FVector(0, 0, 8), FVector(R * 2.2f / 100.f, R * 2.2f / 100.f, 0.16f), FRotator::ZeroRotator, Copper, false);
	for (int32 i = 0; i < 10; i++)
	{
		const float A = i / 10.f * 2 * PI;
		Part(this, Base, Sph, FVector(FMath::Cos(A) * 45.f, FMath::Sin(A) * 45.f, 50.f), FVector(0.08f, 0.08f, 0.5f), FRotator::ZeroRotator, Cream, false);
	}
	// chasing bulb ring
	Ring = Part(this, RootComponent, Cyl, FVector(0, 0, 18), FVector(R * 2.0f / 100.f, R * 2.0f / 100.f, 0.04f), FRotator::ZeroRotator, FLinearColor(0.1f, 0.08f, 0.12f), false);
	for (int32 i = 0; i < 16; i++)
	{
		const float A = i / 16.f * 2 * PI;
		Part(this, Ring, Sph, FVector(FMath::Cos(A) * 47.f, FMath::Sin(A) * 47.f, 60.f), FVector(0.1f, 0.1f, 2.0f), FRotator::ZeroRotator, (i & 1) ? FLinearColor(1.f, 0.85f, 0.3f) : Arena::TeamColor[Team], true, 4.f);
	}
	// spring coil: stacked offset rings
	for (int32 i = 0; i < 7; i++)
	{
		const float A = i * 0.9f;
		Part(this, RootComponent, Cyl, FVector(FMath::Cos(A) * 6.f, FMath::Sin(A) * 6.f, 28.f + i * 7.f), FVector(0.9f, 0.9f, 0.03f), FRotator::ZeroRotator, Chrome, false);
	}
	// striped mushroom cap (red/cream, like a pinball pop bumper)
	Cap = Part(this, RootComponent, Cyl, FVector(0, 0, 82), FVector(R * 1.8f / 100.f, R * 1.8f / 100.f, 0.22f), FRotator::ZeroRotator, FLinearColor(0.85f, 0.12f, 0.1f), false);
	for (int32 i = 0; i < 8; i++)
	{
		const float A = i / 8.f * 2 * PI;
		Part(this, Cap, Cube, FVector(FMath::Cos(A) * 25.f, FMath::Sin(A) * 25.f, 52.f), FVector(0.48f, 0.09f, 0.06f), FRotator(0, FMath::RadiansToDegrees(A), 0), Cream, false);
	}
	Part(this, Cap, Sph, FVector(0, 0, 60), FVector(0.36f, 0.36f, 1.4f), FRotator::ZeroRotator, FLinearColor(1.f, 0.95f, 0.85f), true, 3.f);
	// launch arrow: a bold glowing chevron on a stalk, pointing where you'll fly
	Arrow = Part(this, RootComponent, Cone, FVector(0, 0, 4), FVector(0.7f, 0.7f, 0.9f), FRotator::ZeroRotator, FLinearColor(1.f, 0.82f, 0.25f), true, 5.f);
	Light = NewObject<UPointLightComponent>(this);
	Light->SetupAttachment(RootComponent); Light->SetRelativeLocation(FVector(0, 0, 120));
	Light->SetIntensity(0.f); Light->SetAttenuationRadius(700.f); Light->SetLightColor(FLinearColor(1.f, 0.8f, 0.4f)); Light->SetCastShadows(false);
	Light->RegisterComponent();
	OnRep_Setup();
	PulseT = 0; PulsePow = 0.6f; // placement "pop"
}
void ABumperActor::EndPlay(const EEndPlayReason::Type R)
{
	if (AArenaGameState* GS = GSOf(this)) GS->Bumpers.Remove(this);
	Super::EndPlay(R);
}
void ABumperActor::OnRep_Setup()
{
	if (!Arrow) return;
	const FVector D = FVector(Dir.X, Dir.Y, 0).GetSafeNormal();
	// arrow lies flat, tip pointing along Dir, out past the base
	Arrow->SetRelativeLocation(D * (Arena::BumperR + 55.f) + FVector(0, 0, 12));
	Arrow->SetRelativeRotation(FRotationMatrix::MakeFromZX(D, FVector::UpVector).Rotator());
}
void ABumperActor::Pulse(float Power) { PulseT = 0; PulsePow = FMath::Clamp(0.5f + Power / 600.f, 0.5f, 1.4f); }

void ABumperActor::Tick(float Dt)
{
	Super::Tick(Dt);
	if (HasAuthority() && NowOf(this) > T1) { Destroy(); return; }
	if (!Cap) return;
	Life += Dt; PulseT += Dt;
	// squash-and-stretch on launch, slow spin, bulbs chase
	const float K = PulseT < 0.5f ? FMath::Exp(-7.f * PulseT) * FMath::Cos(PulseT * 38.f) * PulsePow : 0.f;
	Cap->SetRelativeLocation(FVector(0, 0, 82 - K * 30.f));
	Cap->SetRelativeScale3D(FVector(Arena::BumperR * 1.8f / 100.f * (1 + K * 0.25f), Arena::BumperR * 1.8f / 100.f * (1 + K * 0.25f), 0.22f * (1 - K * 0.4f)));
	Cap->AddRelativeRotation(FRotator(0, Dt * 40.f, 0));
	Ring->SetRelativeRotation(FRotator(0, -Life * 120.f, 0));
	const float Bob = 1.f + 0.15f * FMath::Sin(Life * 6.f);
	if (Arrow) Arrow->SetRelativeScale3D(FVector(0.7f, 0.7f, 0.9f) * Bob);
	if (Light) Light->SetIntensity(PulseT < 0.4f ? 60000.f * (1 - PulseT / 0.4f) * PulsePow : 1500.f + 800.f * FMath::Sin(Life * 8.f));
}

// ======================================================================== Breaker wave
AWaveActor::AWaveActor()
{
	PrimaryActorTick.bCanEverTick = true;
	bReplicates = true; bAlwaysRelevant = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}
void AWaveActor::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(AWaveActor, Team); DOREPLIFETIME(AWaveActor, OwnerId); DOREPLIFETIME(AWaveActor, Origin); DOREPLIFETIME(AWaveActor, Dir);
	DOREPLIFETIME(AWaveActor, T0); DOREPLIFETIME(AWaveActor, T1); DOREPLIFETIME(AWaveActor, CrestZ);
}
FVector AWaveActor::Front(float Now) const
{
	const float D = FMath::Max(0.f, Now - T0) * Arena::WaveSpeed;
	return FVector(Origin.X + Dir.X * D, Origin.Y + Dir.Y * D, CrestZ);
}
bool AWaveActor::InWave(const FVector& Feet, float Now) const
{
	if (!Active(Now)) return false;
	const FVector F = Front(Now);
	const float Rx = Feet.X - F.X, Ry = Feet.Y - F.Y;
	const float Along = Rx * Dir.X + Ry * Dir.Y, Lat = FMath::Abs(Rx * -Dir.Y + Ry * Dir.X);
	if (Lat > Arena::WaveHalfW || Along < -Arena::WaveDepth || Along > Arena::WaveDepth * 0.6f) return false;
	const float Gy = Feet.Z - CrestZ;
	return Gy <= 320.f && Gy >= -350.f;
}

void AWaveActor::BeginPlay()
{
	Super::BeginPlay();
	if (AArenaGameState* GS = GSOf(this)) GS->Waves.Add(this);
	if (GetNetMode() == NM_DedicatedServer) return;
	UStaticMesh* Cube = AArenaWorld::Cube(); UStaticMesh* Sph = AArenaWorld::Sphere(); UStaticMesh* Cyl = AArenaWorld::Cylinder();
	// The curl, built edge-on readable: a sloped back, a tall glossy face, a curling lip,
	// a hollow (translucent-looking) centre, a foam crest and a team-coloured crown.
	const int32 Cols = 9;
	for (int32 c = 0; c < Cols; c++)
	{
		const float Y = (c / (float)(Cols - 1) - 0.5f) * Arena::WaveHalfW * 2.f;
		const float Edge = 1.f - FMath::Pow(FMath::Abs(c / (float)(Cols - 1) - 0.5f) * 2.f, 2.f); // lower at the edges
		const float H = 120.f + 140.f * Edge;
		Parts.Add(Part(this, RootComponent, Cube, FVector(-90, Y, H * 0.35f), FVector(1.6f, Arena::WaveHalfW * 2.f / Cols / 100.f + 0.05f, H * 0.7f / 100.f), FRotator(-35, 0, 0), Deep, true, 0.8f));
		Parts.Add(Part(this, RootComponent, Cube, FVector(0, Y, H * 0.55f), FVector(0.35f, Arena::WaveHalfW * 2.f / Cols / 100.f + 0.05f, H / 100.f), FRotator(-12, 0, 0), Teal, true, 1.6f));
		Parts.Add(Part(this, RootComponent, Cyl, FVector(40, Y, H * 1.02f), FVector(0.7f, 0.7f, Arena::WaveHalfW * 2.f / Cols / 100.f + 0.06f), FRotator(0, 0, 90), FLinearColor(0.6f, 0.95f, 1.f), true, 2.2f));
		Parts.Add(Part(this, RootComponent, Sph, FVector(55, Y, H * 1.1f), FVector(0.55f, 0.55f, 0.4f), FRotator::ZeroRotator, Foam, true, 3.5f));
		Parts.Add(Part(this, RootComponent, Cube, FVector(-20, Y, H * 1.25f), FVector(0.25f, Arena::WaveHalfW * 2.f / Cols / 100.f, 0.08f), FRotator::ZeroRotator, Arena::TeamColor[Team], true, 4.f));
	}
	// foam skirt at the base
	for (int32 i = 0; i < 14; i++)
		Parts.Add(Part(this, RootComponent, Sph, FVector(FMath::FRandRange(-30, 70), FMath::FRandRange(-Arena::WaveHalfW, Arena::WaveHalfW), 10), FVector(FMath::FRandRange(0.4f, 0.8f), FMath::FRandRange(0.4f, 0.8f), 0.25f), FRotator::ZeroRotator, Foam, true, 2.5f));
}
void AWaveActor::EndPlay(const EEndPlayReason::Type R)
{
	if (AArenaGameState* GS = GSOf(this)) GS->Waves.Remove(this);
	Super::EndPlay(R);
}

void AWaveActor::Tick(float Dt)
{
	Super::Tick(Dt);
	const float Now = NowOf(this);
	if (HasAuthority() && Now > T1 + 0.3f) { Destroy(); return; }
	SetActorLocationAndRotation(Front(Now), FVector(Dir.X, Dir.Y, 0).Rotation());
	if (GetNetMode() == NM_DedicatedServer) return;
	Anim += Dt;
	const float Grow = FMath::Clamp((Now - T0) * 6.f, 0.f, 1.f) * FMath::Clamp((T1 - Now) * 4.f, 0.f, 1.f);
	SetActorScale3D(FVector(1.f, 0.3f + 0.7f * Grow, FMath::Max(0.05f, Grow) * (1.f + 0.06f * FMath::Sin(Anim * 14.f))));
	if (AArenaFx* Fx = AArenaFx::Get(this))
	{
		if (!Active(Now)) return;
		const FVector F = GetActorLocation(); const FVector R(-Dir.Y, Dir.X, 0);
		// crest spray blown forward, plus a foam wake left on the deck
		for (int32 i = 0; i < 3; i++)
		{
			const FVector P = F + R * FMath::FRandRange(-Arena::WaveHalfW, Arena::WaveHalfW) + FVector(0, 0, FMath::FRandRange(200, 280));
			Fx->Particle(P, (FVector)Dir * FMath::FRandRange(600, 1100) + FVector(0, 0, FMath::FRandRange(100, 500)) + FMath::VRand() * 120.f, FLinearColor(0.85f, 1.f, 1.f), FMath::FRandRange(8, 16), 0.7f, 1500.f, 0.4f, EFxShape::Sphere, true);
		}
		if (FMath::FRand() < Dt * 40.f)
			Fx->Particle(F - (FVector)Dir * 120.f + R * FMath::FRandRange(-Arena::WaveHalfW, Arena::WaveHalfW) + FVector(0, 0, 8), FVector::ZeroVector, Foam, FMath::FRandRange(20, 40), 1.2f, 0, 0, EFxShape::Disc, true);
	}
}

// ======================================================================== Multiball
APinballActor::APinballActor()
{
	PrimaryActorTick.bCanEverTick = true;
	bReplicates = true; bAlwaysRelevant = true;
	SetReplicatingMovement(true);
	Ball = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Ball"));
	RootComponent = Ball;
	Ball->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Ball->SetRelativeScale3D(FVector(Arena::PinR * 2.f / 100.f));
	Light = CreateDefaultSubobject<UPointLightComponent>(TEXT("Light"));
	Light->SetupAttachment(Ball);
	Light->SetAttenuationRadius(900.f); Light->SetIntensity(6000.f); Light->SetLightColor(FLinearColor(1.f, 0.9f, 0.6f)); Light->SetCastShadows(false);
}
void APinballActor::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(APinballActor, Team);
}

void APinballActor::Tick(float Dt)
{
	Super::Tick(Dt);
	if (Ball && !Ball->GetStaticMesh())
	{
		Ball->SetStaticMesh(AArenaWorld::Sphere());
		Ball->SetMaterial(0, AArenaFx::GlowMat(this, FLinearColor(0.9f, 0.9f, 1.f), 1.2f));
		// chrome rings so the spin reads
		for (int32 i = 0; i < 3; i++)
			Part(this, Ball, AArenaWorld::Cylinder(), FVector::ZeroVector, FVector(1.04f, 1.04f, 0.06f), FRotator(i * 60.f, 0, i * 45.f), i == 0 ? Arena::TeamColor[Team] : FLinearColor(1.f, 0.8f, 0.3f), true, 3.f);
	}
	if (HasAuthority()) ServerStep(Dt);
	FlashT += Dt; Spin += Dt;
	if (Light) Light->SetIntensity(FlashT < 0.25f ? 90000.f * (1.f - FlashT / 0.25f) : 6000.f + 2000.f * FMath::Sin(Spin * 20.f));
	if (Ball) Ball->AddLocalRotation(FRotator(Dt * 720.f, Dt * 200.f, 0));
	if (GetNetMode() != NM_DedicatedServer)
		if (AArenaFx* Fx = AArenaFx::Get(this))
			if (FMath::FRand() < Dt * 45.f)
				Fx->Particle(GetActorLocation() + FMath::VRand() * 50.f, FMath::VRand() * 120.f, FMath::RandBool() ? FLinearColor(1.f, 0.85f, 0.35f) : Arena::TeamColor[Team], 7.f, 0.35f, 0, 1.f, EFxShape::Star, true);
}

void APinballActor::ServerStep(float Dt)
{
	UWorld* W = GetWorld(); AArenaGameState* GS = GSOf(this);
	const float Now = NowOf(this);
	if (Now > T1)
	{
		if (GS) GS->MC_Splash(GetActorLocation(), 1.5f, 2);
		Destroy(); return;
	}
	Vel.Z -= Arena::Gravity * Dt;
	const float Sp = FVector2D(Vel.X, Vel.Y).Size();
	if (Sp > 1.f) { const float Want = FMath::Max(Arena::PinSpeed, Sp - 600.f * Dt); Vel.X *= Want / Sp; Vel.Y *= Want / Sp; }
	// move with sweep, bounce off walls, roll on floors
	FVector Delta = Vel * Dt;
	for (int32 It = 0; It < 3 && !Delta.IsNearlyZero(); It++)
	{
		FHitResult H;
		FCollisionQueryParams Q; Q.AddIgnoredActor(this);
		const FVector From = GetActorLocation();
		if (W->SweepSingleByChannel(H, From, From + Delta, FQuat::Identity, ECC_WorldStatic, FCollisionShape::MakeSphere(Arena::PinR), Q))
		{
			SetActorLocation(H.Location);
			const FVector N = H.ImpactNormal;
			const float VN = FVector::DotProduct(Vel, N);
			if (N.Z > 0.6f) { Vel.Z = FMath::Max(0.f, Vel.Z - VN * N.Z); }
			else
			{
				Vel -= 2.f * VN * N;
				if (GS) GS->MC_Splash(H.ImpactPoint, 0.8f, 3);
			}
			Delta = (From + Delta - H.Location);
			Delta -= FVector::DotProduct(Delta, N) * N;
		}
		else { SetActorLocation(From + Delta); break; }
	}
	// bumpers fling pinballs too
	if (GS)
		for (const TWeakObjectPtr<ABumperActor>& B : GS->Bumpers)
		{
			if (!B.IsValid()) continue;
			const FVector D = GetActorLocation() - B->GetActorLocation();
			const int32 Key = -(int32)B->GetUniqueID();
			if (FVector2D(D.X, D.Y).Size() < Arena::BumperR + Arena::PinR && FMath::Abs(D.Z) < 150.f && Rehit.FindRef(Key) < Now)
			{
				Rehit.Add(Key, Now + 0.5f);
				Vel = FVector(B->Dir.X, B->Dir.Y, 0) * 2000.f + FVector(0, 0, 500.f);
				GS->MC_Bump(B->GetActorLocation(), 0, 1000.f);
			}
		}
	// players
	if (AArenaGameMode* GM = W->GetAuthGameMode<AArenaGameMode>()) GM->PinballTouch(this);
}
