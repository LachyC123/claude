#include "ArenaBot.h"
#include "ArenaCharacter.h"
#include "ArenaGameMode.h"
#include "ArenaGameState.h"
#include "ArenaMap.h"
#include "ArenaTypes.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Engine/World.h"

namespace
{
	const FName Routes[] = { "pool", "pool", "flank", "flank", "prom", "balcony" };
	const TCHAR* PointNodes[] = { TEXT("pointC"), TEXT("pointSW"), TEXT("pointSE"), TEXT("pointN"), TEXT("rampMW"), TEXT("rampME") };
	struct FDiff { float Err, React, Turn, Burst; };
	// errors in radians and turn rates in rad/s, as tuned in the web build
	const FDiff Diffs[] = { { 0.13f, 0.6f, 4.5f, 0.6f }, { 0.075f, 0.4f, 6.5f, 0.8f }, { 0.04f, 0.24f, 9.f, 0.95f }, { 0.1f, 0.5f, 5.f, 0.f } };
	float AngDiff(float A, float B) { return FMath::FindDeltaAngleDegrees(B, A); }
}

AArenaBot::AArenaBot()
{
	bWantsPlayerState = true;
	PrimaryActorTick.bCanEverTick = true;
	bSetControlRotationFromPawnOrientation = false;
}

void AArenaBot::OnPossess(APawn* P)
{
	Super::OnPossess(P);
	bFresh = true; Path.Reset(); Pi = 0; Mode = TEXT("objective"); TargetId = 0;
}

bool AArenaBot::Los(const FVector& A, const FVector& B, int32 Team) const
{
	return !GetWorld()->LineTraceTestByChannel(A, B, ECC_Visibility, AArenaGameMode::ShotQuery(GetWorld(), Team));
}

void AArenaBot::Tick(float Dt)
{
	Super::Tick(Dt);
	AArenaCharacter* C = Cast<AArenaCharacter>(GetPawn());
	AArenaGameMode* GM = GetWorld()->GetAuthGameMode<AArenaGameMode>();
	if (!C || !GM) return;
	if (C->bAlive && !bWasAlive) bFresh = true; // respawned: start over
	bWasAlive = C->bAlive;
	if (!C->bAlive) return;
	const AArenaGameState* G = GM->AGS();
	if (!G || G->Phase != EArenaPhase::Playing) { SetControlRotation(FRotator(Pitch, Yaw, 0)); return; }
	Think(C, GM, Dt);
}

void AArenaBot::Think(AArenaCharacter* C, AArenaGameMode* GM, float Dt)
{
	const FDiff& D = Diffs[FMath::Clamp(Difficulty, 0, 3)];
	const float T = GM->Now();
	const FVector Loc = C->GetActorLocation(), Feet = C->Feet();
	if (bFresh)
	{
		bFresh = false; Yaw = C->GetActorRotation().Yaw; Pitch = 0; Route = Routes[FMath::RandRange(0, 5)];
		LastPos = Loc; Dwell = 0; PerchT = 0; Path.Reset(); Pi = 0; Mode = TEXT("objective");
	}
	const FVector Eye = Loc + FVector(0, 0, 65.f);

	// ---- perception ----
	PercT -= Dt;
	AArenaCharacter* Target = TargetId ? GM->CharById(TargetId) : nullptr;
	if (Target && !Target->bAlive) Target = nullptr;
	if (PercT <= 0)
	{
		PercT = 0.12f + FMath::FRand() * 0.06f;
		AArenaCharacter* Best = nullptr; float Bs = 1e9f;
		const FVector Fw = FRotator(0, Yaw, 0).Vector();
		for (AArenaCharacter* Q : GM->AllChars())
		{
			if (!Q->bAlive || Q->Team == C->Team || Q->ProtT > 0) continue;
			const FVector Dl = Q->GetActorLocation() - Loc; const float Dist = Dl.Size2D();
			if (Dist > 3800.f) continue;
			const float Facing = FVector::DotProduct(FVector(Dl.X, Dl.Y, 0) / FMath::Max(Dist, 1.f), Fw);
			const bool bAware = Facing > -0.25f || Dist < 700.f || T - C->LastHurt < 2.f;
			if (!bAware || !Los(Eye, Q->GetActorLocation() + FVector(0, 0, 20.f), C->Team)) continue;
			const float Score = Dist / 100.f + Q->Health * 0.03f + (Q->PlayerId() == TargetId ? -4.f : 0.f);
			if (Score < Bs) { Bs = Score; Best = Q; }
		}
		if (Best) { if (Best->PlayerId() != TargetId) { TargetId = Best->PlayerId(); SeenT = T; } LostT = T; Target = Best; }
		else if (T - LostT > 1.2f) { TargetId = 0; Target = nullptr; }
	}

	// ---- mode ----
	const float HpF = C->Health / C->Def().Hp;
	if (Mode != TEXT("retreat") && HpF < 0.34f && T - C->LastHurt < 3.f) { Mode = TEXT("retreat"); Path.Reset(); Pi = 0; }
	else if (Mode == TEXT("retreat") && (HpF > 0.75f || (T - C->LastHurt > 7.f && HpF > 0.5f))) { Mode = TEXT("objective"); Path.Reset(); Pi = 0; }

	// ---- pick a path ----
	const bool bOnPoint = ArenaMap::InCapture(Feet);
	const float FeetY = Feet.Z / 100.f; // arena height in metres
	if (Pi >= Path.Num())
	{
		if (Mode == TEXT("retreat")) SetPath(C, ArenaMap::NavId(C->Team == 0 ? TEXT("retreatW") : TEXT("retreatE")));
		else if (bOnPoint || Dwell > 0)
		{
			// hold the point, shuffling between spots so a tie gets broken
			Dwell -= Dt;
			if (Dwell <= 0) { Dwell = 1.5f + FMath::FRand() * 2.5f; SetPath(C, ArenaMap::NavId(PointNodes[FMath::RandRange(0, 3)])); }
		}
		else if (Route == TEXT("balcony") && FeetY < 2.f && PerchT == 0) { PerchT = 4.f + FMath::FRand() * 4.f; SetPath(C, ArenaMap::NavId(TEXT("balEdge"))); }
		else if (FeetY > 2.5f && PerchT > 0)
		{
			PerchT -= Dt; // perched on the balcony: hold, then take the fun way down
			if (PerchT <= 0) { PerchT = -1; SetPath(C, ArenaMap::NavId(TEXT("pointN"))); }
		}
		else SetPath(C, ArenaMap::NavId(PointNodes[FMath::RandRange(0, 5)]));
	}

	// ---- follow the path ----
	const TArray<FArenaNavNode>& Nav = ArenaMap::Nav();
	FVector Wish = FVector::ZeroVector; bool bMoving = false;
	if (Path.IsValidIndex(Pi))
	{
		FVector N = Nav[Path[Pi]].Pos;
		const bool bHasPrev = Pi > 0;
		const FVector Prev = bHasPrev ? Nav[Path[Pi - 1]].Pos : FVector::ZeroVector;
		FVector Dl = N - Feet; float Dist = Dl.Size2D();
		const bool bPassed = bHasPrev && ((Feet.X - N.X) * (N.X - Prev.X) + (Feet.Y - N.Y) * (N.Y - Prev.Y)) > 0 && Dist < 300.f;
		if ((Dist < 75.f || bPassed) && FMath::Abs(Feet.Z - N.Z) < 160.f)
		{
			Pi++; StuckN = 0;
			if (Path.IsValidIndex(Pi)) { N = Nav[Path[Pi]].Pos; Dl = N - Feet; Dist = Dl.Size2D(); UseSignatureOnRoute(C, GM, N); }
		}
		if (Path.IsValidIndex(Pi) && Dist > 1.f) { Wish = FVector(Dl.X, Dl.Y, 0) / Dist; bMoving = true; }
	}

	// ---- combat ----
	bool bFire = false;
	const FVector Right = FRotationMatrix(FRotator(0, Yaw, 0)).GetUnitAxis(EAxis::Y);
	if (Target)
	{
		const FOpDef& O = C->Def();
		const FVector TL = Target->GetActorLocation();
		const float Dist = FVector::Dist2D(TL, Loc);
		const float Lead = FMath::Min(0.5f, Dist / O.ProjSpeed);
		const FVector Pivot = Loc + FVector(0, 0, 75.f) + Right * 55.f;
		// harder bots go for the crit zone more often
		const float AimZ = Difficulty >= 2 ? 45.f : 15.f;
		const FVector Aim = TL + Target->GetVelocity() * FVector(1, 1, 0.3f) * Lead + FVector(0, 0, AimZ) - Pivot;
		NoiseV += (FMath::FRand() - 0.5f) * 6.f * Dt; NoiseV *= 0.96f;
		Noise = FMath::Clamp(Noise + NoiseV * Dt * 8.f, -1.f, 1.f);
		const float WantYaw = FMath::RadiansToDegrees(FMath::Atan2(Aim.Y, Aim.X) + Noise * D.Err);
		const float WantPitch = FMath::RadiansToDegrees(FMath::Atan2(Aim.Z, Aim.Size2D()) + NoiseV * D.Err * 0.5f);
		const float Dy = AngDiff(WantYaw, Yaw);
		const float TurnDeg = FMath::RadiansToDegrees(D.Turn) * Dt;
		Yaw += FMath::Clamp(Dy, -TurnDeg, TurnDeg);
		Pitch += (WantPitch - Pitch) * FMath::Min(1.f, 10.f * Dt);
		const bool bVisible = T - LostT < 0.2f;
		const float DyRad = FMath::DegreesToRadians(FMath::Abs(Dy));
		bFire = bVisible && DyRad < 0.12f + 1.2f / FMath::Max(2.f, Dist / 100.f) && T - SeenT > D.React && FMath::FRand() < D.Burst;
		// strafe while fighting
		StrafeT -= Dt;
		if (StrafeT <= 0) { StrafeT = 0.5f + FMath::FRand() * 0.9f; Strafe = FMath::RandBool() ? -1.f : 1.f; }
		if (!bMoving || bOnPoint)
		{
			const FVector NP = Feet + Right * Strafe * 120.f;
			FHitResult H;
			const bool bGround = GetWorld()->LineTraceSingleByChannel(H, NP + FVector(0, 0, 60.f), NP - FVector(0, 0, 120.f), ECC_Visibility, AArenaGameMode::ShotQuery(GetWorld(), C->Team));
			const bool bSafe = bGround && FMath::Abs(H.ImpactPoint.Z - Feet.Z) < 70.f && (!bOnPoint || FVector::Dist2D(NP, ArenaMap::CapturePos) < ArenaMap::CaptureR - 50.f);
			if (bSafe) { Wish = Wish * 0.4f + Right * Strafe; bMoving = true; }
		}
		else if (Mode != TEXT("retreat")) Wish += Right * Strafe * 0.45f;
		// ultimates once a fight is properly on
		if (D.Burst > 0 && C->Ult >= 100.f && bVisible && DyRad < 0.25f && Dist < (C->Op == EArenaOp::Riptide ? 2000.f : 1600.f) && Dist > 300.f) GM->ActUlt(C);
	}
	else if (bMoving)
	{
		const float Dy = AngDiff(FMath::RadiansToDegrees(FMath::Atan2(Wish.Y, Wish.X)), Yaw);
		const float TurnDeg = FMath::RadiansToDegrees(7.f) * Dt;
		Yaw += FMath::Clamp(Dy, -TurnDeg, TurnDeg);
		Pitch += (0 - Pitch) * FMath::Min(1.f, 6.f * Dt);
	}
	else Yaw += FMath::RadiansToDegrees(FMath::Sin(T * 0.7f + C->PlayerId()) * 0.9f) * Dt; // watch the approaches

	// ---- stuck detection ----
	const UArenaMovement* Mv = Cast<UArenaMovement>(C->GetCharacterMovement());
	if (bMoving && Mv && !Mv->bRiding && !Mv->bSurfing)
	{
		StuckT += Dt;
		if (StuckT >= 0.8f)
		{
			const float Moved = FVector::Dist2D(Loc, LastPos);
			LastPos = Loc; StuckT = 0;
			if (Moved < 90.f)
			{
				StuckN++; JumpT = 0.25f; SideT = 0.45f; Strafe = FMath::RandBool() ? -1.f : 1.f;
				if (StuckN == 2) { Path.Reset(); Pi = 0; Dwell = 0; }
				if (StuckN >= 4)
				{
					UE_LOG(LogTemp, Warning, TEXT("bot nav failure at %s heading to %s"), *Loc.ToString(), Path.IsValidIndex(Pi) ? *Nav[Path[Pi]].Name : TEXT("?"));
					Path.Reset(); Pi = 0; StuckN = 0; Dwell = 0;
				}
			}
			else StuckN = 0;
		}
	}
	else { StuckT = 0; LastPos = Loc; }
	if (SideT > 0) { SideT -= Dt; Wish += FVector(-Wish.Y, Wish.X, 0) * Strafe * 1.2f; }
	if (JumpT > 0) { JumpT -= Dt; C->Jump(); } else C->StopJumping();

	Pitch = FMath::Clamp(Pitch, -80.f, 80.f);
	Yaw = FRotator::NormalizeAxis(Yaw);
	SetControlRotation(FRotator(Pitch, Yaw, 0));
	if (bMoving) C->AddMovementInput(Wish.GetSafeNormal2D(), 1.f);
	if (bFire) GM->Fire(C, 0, Yaw, Pitch, false);
}

void AArenaBot::SetPath(AArenaCharacter* C, int32 Goal)
{
	const FVector Feet = C->Feet();
	const int32 Team = C->Team;
	int32 Start = ArenaMap::Nearest(Feet, [&](const FArenaNavNode& N)
	{
		return FMath::Abs(N.Pos.Z - Feet.Z) < 150.f && Los(Feet + FVector(0, 0, 100.f), N.Pos + FVector(0, 0, 100.f), Team);
	});
	if (Start < 0) Start = ArenaMap::Nearest(Feet, [](const FArenaNavNode&) { return true; });
	if (Start < 0 || Goal < 0) { Path.Reset(); Pi = 0; return; }
	const FName Pref = Route; const bool bRetreat = Mode == TEXT("retreat");
	// costs are in centimetres: a 5 m detour bias in the web build is 500 here
	Path = ArenaMap::FindPath(Start, Goal, [&](const FArenaNavNode& N) { return bRetreat ? 0.f : N.Has(Pref) ? 0.f : Pref == TEXT("pool") ? 0.f : 500.f; });
	Pi = 0;
	if (Path.Num() == 0) Path.Add(Start);
}

void AArenaBot::UseSignatureOnRoute(AArenaCharacter* C, AArenaGameMode* GM, const FVector& Next)
{
	if (C->AbilCd > 0 || TargetId) return;
	const FVector Feet = C->Feet();
	const float Dist = FVector::Dist2D(Next, Feet);
	if (Dist < 750.f || FMath::Abs(Next.Z - Feet.Z) > 80.f) return;
	if (C->Op == EArenaOp::Riptide) { if (C->RecT <= 0) GM->ActSlip(C); return; }
	const FVector Dir = FVector(Next.X - Feet.X, Next.Y - Feet.Y, 0) / Dist;
	const float Reach = FMath::Min(Arena::BumperRange - 100.f, 350.f);
	GM->ActBumper(C, Feet + Dir * Reach, FMath::RadiansToDegrees(FMath::Atan2(Dir.Y, Dir.X)));
}
