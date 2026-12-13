#include "ArenaGameMode.h"
#include "ArenaGameState.h"
#include "ArenaPlayerState.h"
#include "ArenaPlayerController.h"
#include "ArenaCharacter.h"
#include "ArenaEntities.h"
#include "ArenaBot.h"
#include "ArenaHUD.h"
#include "ArenaMap.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Components/CapsuleComponent.h"
#include "Kismet/GameplayStatics.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "ArenaWorld.h"

namespace
{
	const TCHAR* BotNames[] = { TEXT("Dot"), TEXT("Skip"), TEXT("Marlow"), TEXT("Pip"), TEXT("Juno"), TEXT("Bram"), TEXT("Odie"), TEXT("Wren"), TEXT("Fizz"), TEXT("Tully") };
}

AArenaGameMode::AArenaGameMode()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	GameStateClass = AArenaGameState::StaticClass();
	PlayerStateClass = AArenaPlayerState::StaticClass();
	PlayerControllerClass = AArenaPlayerController::StaticClass();
	HUDClass = AArenaHUD::StaticClass();
	DefaultPawnClass = AArenaCharacter::StaticClass();
	bUseSeamlessTravel = false;
}

void AArenaGameMode::InitGame(const FString& MapName, const FString& Options, FString& Error)
{
	Super::InitGame(MapName, Options, Error);
	OptTeamSize = FMath::Clamp(UGameplayStatics::GetIntOption(Options, TEXT("TeamSize"), 3), 1, 3);
	bOptBots = UGameplayStatics::GetIntOption(Options, TEXT("Bots"), 1) != 0;
	OptDiff = FMath::Clamp(UGameplayStatics::GetIntOption(Options, TEXT("Diff"), 1), 0, 3);
}

void AArenaGameMode::InitGameState()
{
	Super::InitGameState();
	if (AArenaGameState* GS = AGS()) { GS->TeamSize = OptTeamSize; GS->bBots = bOptBots; GS->Difficulty = OptDiff; GS->Phase = EArenaPhase::Warmup; }
}

AArenaGameState* AArenaGameMode::AGS() const { return GetGameState<AArenaGameState>(); }
float AArenaGameMode::Now() const { const AArenaGameState* G = AGS(); return G ? G->Now() : GetWorld()->GetTimeSeconds(); }

TArray<AArenaCharacter*> AArenaGameMode::AllChars() const
{
	TArray<AArenaCharacter*> Out;
	for (TActorIterator<AArenaCharacter> It(GetWorld()); It; ++It) Out.Add(*It);
	return Out;
}
AArenaCharacter* AArenaGameMode::CharById(int32 Id) const
{
	for (TActorIterator<AArenaCharacter> It(GetWorld()); It; ++It) if (It->PlayerId() == Id) return *It;
	return nullptr;
}

FCollisionQueryParams AArenaGameMode::ShotQuery(UWorld* W, int32 Team)
{
	FCollisionQueryParams Q(SCENE_QUERY_STAT(ArenaShot), false);
	for (TActorIterator<APawn> It(W); It; ++It) Q.AddIgnoredActor(*It);
	if (AArenaWorld* AW = Team >= 0 ? AArenaWorld::Get(W) : nullptr)
		for (UPrimitiveComponent* G : AW->GatesFor(Team)) Q.AddIgnoredComponent(G);
	return Q;
}

// ============================================================================ players
FString AArenaGameMode::InitNewPlayer(APlayerController* PC, const FUniqueNetIdRepl& Id, const FString& Options, const FString& Portal)
{
	const FString R = Super::InitNewPlayer(PC, Id, Options, Portal);
	if (AArenaPlayerState* PS = PC->GetPlayerState<AArenaPlayerState>())
	{
		PS->Op = UGameplayStatics::GetIntOption(Options, TEXT("Op"), 0) == 1 ? EArenaOp::Clank : EArenaOp::Riptide;
		const int32 C0 = TeamCount(0, true), C1 = TeamCount(1, true);
		PS->Team = C0 <= C1 ? 0 : 1;
		bool bAnyHost = false;
		for (APlayerState* P : GameState->PlayerArray) if (const AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) bAnyHost |= A->bHost;
		PS->bHost = !bAnyHost;
		// a human joining mid-match takes over a bot's slot on the smaller team
		if (AGS() && AGS()->Phase != EArenaPhase::Warmup)
			for (APlayerState* P : GameState->PlayerArray)
				if (AArenaPlayerState* B = Cast<AArenaPlayerState>(P))
					if (B->bArenaBot && B->Team == PS->Team)
						if (AController* BC = Cast<AController>(B->GetOwner()))
						{
							PS->Kills = B->Kills; PS->Deaths = B->Deaths; PS->Damage = B->Damage;
							if (APawn* Pw = BC->GetPawn()) Pw->Destroy();
							BC->Destroy();
							break;
						}
	}
	return R;
}

void AArenaGameMode::HandleStartingNewPlayer_Implementation(APlayerController* NewPlayer) { SpawnFor(NewPlayer); }

void AArenaGameMode::Logout(AController* Exiting)
{
	const AArenaPlayerState* PS = Exiting ? Exiting->GetPlayerState<AArenaPlayerState>() : nullptr;
	const bool bWasHost = PS && PS->bHost;
	if (APawn* P = Exiting ? Exiting->GetPawn() : nullptr) P->Destroy();
	Super::Logout(Exiting);
	if (bWasHost)
		for (APlayerState* P : GameState->PlayerArray)
			if (AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) if (!A->bArenaBot && A != PS) { A->bHost = true; break; }
	if (AGS() && AGS()->Phase != EArenaPhase::Warmup && bOptBots) bRefill = true; // next tick, once the leaver is gone
}

int32 AArenaGameMode::TeamCount(int32 Team, bool bHumansOnly) const
{
	int32 N = 0;
	if (!GameState) return 0;
	for (APlayerState* P : GameState->PlayerArray)
		if (const AArenaPlayerState* A = Cast<AArenaPlayerState>(P))
			if (A->Team == Team && (!bHumansOnly || !A->bArenaBot) && !A->IsPendingKillPending()) N++;
	return N;
}

bool AArenaGameMode::IsHost(const AArenaPlayerState* PS) const { return PS && (PS->bHost || GetNetMode() == NM_Standalone); }

FString AArenaGameMode::BotName() const
{
	for (const TCHAR* N : BotNames)
	{
		const FString Name = FString(N) + TEXT(" (bot)");
		bool bUsed = false;
		for (APlayerState* P : GameState->PlayerArray) bUsed |= P->GetPlayerName() == Name;
		if (!bUsed) return Name;
	}
	return TEXT("Bot");
}

void AArenaGameMode::SpawnFor(AController* C)
{
	AArenaPlayerState* PS = C ? C->GetPlayerState<AArenaPlayerState>() : nullptr;
	if (!PS) return;
	if (AArenaCharacter* Ex = Cast<AArenaCharacter>(C->GetPawn())) { Ex->Team = PS->Team; Ex->Op = PS->Op; Respawn(Ex); return; }
	int32 Idx = 0;
	for (APlayerState* P : GameState->PlayerArray) { if (P == PS) break; if (const AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) if (A->Team == PS->Team) Idx++; }
	const FArenaSpawn& S = ArenaMap::Spawn(PS->Team, Idx);
	FActorSpawnParameters SP; SP.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButAlwaysSpawn;
	AArenaCharacter* Ch = GetWorld()->SpawnActorDeferred<AArenaCharacter>(AArenaCharacter::StaticClass(), FTransform(FRotator(0, S.Yaw, 0), S.Pos), nullptr, nullptr, ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButAlwaysSpawn);
	if (!Ch) return;
	Ch->Team = PS->Team; Ch->Op = PS->Op; Ch->Health = Arena::Op(PS->Op).Hp;
	UGameplayStatics::FinishSpawningActor(Ch, FTransform(FRotator(0, S.Yaw, 0), S.Pos));
	C->Possess(Ch);
	C->SetControlRotation(FRotator(0, S.Yaw, 0));
	Respawn(Ch);
}

void AArenaGameMode::Respawn(AArenaCharacter* C)
{
	AArenaPlayerState* PS = C->GetPlayerState<AArenaPlayerState>();
	if (PS) { C->Team = PS->Team; C->Op = PS->Op; }
	int32 Idx = 0;
	if (PS) for (APlayerState* P : GameState->PlayerArray) { if (P == PS) break; if (const AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) if (A->Team == PS->Team) Idx++; }
	const FArenaSpawn& S = ArenaMap::Spawn(C->Team, Idx);
	C->TeleportTo(S.Pos, FRotator(0, S.Yaw, 0), false, true);
	if (AController* Ctl = C->GetController())
	{
		Ctl->SetControlRotation(FRotator(0, S.Yaw, 0));
		if (APlayerController* PC = Cast<APlayerController>(Ctl)) PC->ClientSetRotation(FRotator(0, S.Yaw, 0), true);
	}
	C->Health = C->Def().Hp; C->bAlive = true; C->RespawnT = 0; C->ProtT = Arena::SpawnProt;
	C->FireCd = 0.3f; C->RecT = 0; C->CastT = 0; C->RecPts.Reset(); C->History.Reset();
	C->SetActorEnableCollision(true);
	C->GetCharacterMovement()->StopMovementImmediately();
	C->GetCharacterMovement()->SetMovementMode(MOVE_Walking);
	C->OnRep_Alive();
	if (AArenaGameState* G = AGS()) G->MC_Cast(C->PlayerId(), ArenaCast::Spawn, 0, S.Pos);
}

void AArenaGameMode::FillBots()
{
	AArenaGameState* G = AGS();
	if (!G || !bOptBots) return;
	for (int32 T = 0; T < 2; T++)
		while (TeamCount(T, false) < OptTeamSize)
		{
			FActorSpawnParameters SP; SP.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
			AArenaBot* B = GetWorld()->SpawnActor<AArenaBot>(AArenaBot::StaticClass(), FTransform::Identity, SP);
			if (!B) break;
			AArenaPlayerState* PS = B->GetPlayerState<AArenaPlayerState>();
			if (!PS) { B->Destroy(); break; }
			PS->bArenaBot = true; PS->Team = T; PS->SetPlayerName(BotName());
			// alternate operators so every match shows both kits
			int32 NR = 0, NC = 0;
			for (APlayerState* P : GameState->PlayerArray) if (const AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) if (A->Team == T && A != PS) (A->Op == EArenaOp::Riptide ? NR : NC)++;
			PS->Op = NR <= NC ? EArenaOp::Riptide : EArenaOp::Clank;
			B->Difficulty = OptDiff;
			SpawnFor(B);
		}
	// too many on a team (someone swapped)? drop the extra bots
	for (int32 T = 0; T < 2; T++)
		for (APlayerState* P : TArray<TObjectPtr<APlayerState>>(GameState->PlayerArray))
		{
			if (TeamCount(T, false) <= OptTeamSize) break;
			AArenaPlayerState* A = Cast<AArenaPlayerState>(P);
			if (A && A->bArenaBot && A->Team == T)
				if (AController* BC = Cast<AController>(A->GetOwner())) { if (APawn* Pw = BC->GetPawn()) Pw->Destroy(); BC->Destroy(); }
		}
}

void AArenaGameMode::RemoveBots()
{
	for (TActorIterator<AArenaBot> It(GetWorld()); It; ++It)
	{
		if (APawn* P = It->GetPawn()) P->Destroy();
		It->Destroy();
	}
}

// ============================================================================ lobby / flow
void AArenaGameMode::SetOp(AArenaPlayerState* PS, EArenaOp Op)
{
	if (!PS || PS->Op == Op) return;
	const AArenaGameState* G = AGS();
	if (G && G->Phase == EArenaPhase::Playing)
	{
		// mid-match swaps happen at the next respawn, or right away from the spawn hut
		AArenaCharacter* C = Cast<AArenaCharacter>(PS->GetPawn());
		PS->Op = Op;
		if (C && (!C->bAlive || FVector::Dist2D(C->GetActorLocation(), ArenaMap::Spawn(PS->Team, 0).Pos) < 700.f)) Respawn(C);
		return;
	}
	PS->Op = Op;
	if (AArenaCharacter* C = Cast<AArenaCharacter>(PS->GetPawn())) Respawn(C);
}

void AArenaGameMode::SwapTeam(AArenaPlayerState* PS)
{
	const AArenaGameState* G = AGS();
	if (!PS || !G || G->Phase == EArenaPhase::Playing || G->Phase == EArenaPhase::Countdown) return;
	PS->Team = 1 - PS->Team;
	if (AArenaCharacter* C = Cast<AArenaCharacter>(PS->GetPawn())) Respawn(C);
}

void AArenaGameMode::SetRules(AArenaPlayerState* PS, int32 TeamSize, bool bBots, int32 Diff)
{
	if (!IsHost(PS)) return;
	OptTeamSize = FMath::Clamp(TeamSize, 1, 3); bOptBots = bBots; OptDiff = FMath::Clamp(Diff, 0, 3);
	if (AArenaGameState* G = AGS()) { G->TeamSize = OptTeamSize; G->bBots = bOptBots; G->Difficulty = OptDiff; }
}

void AArenaGameMode::StartMatch(AArenaPlayerState* PS)
{
	AArenaGameState* G = AGS();
	if (!G || !IsHost(PS) || G->Phase == EArenaPhase::Countdown || G->Phase == EArenaPhase::Playing) return;
	RemoveBots();
	FillBots();
	Projs.Reset();
	for (TActorIterator<AStreamActor> It(GetWorld()); It; ++It) It->Destroy();
	for (TActorIterator<ABumperActor> It(GetWorld()); It; ++It) It->Destroy();
	for (TActorIterator<AWaveActor> It(GetWorld()); It; ++It) It->Destroy();
	for (TActorIterator<APinballActor> It(GetWorld()); It; ++It) It->Destroy();
	G->Round++;
	G->Score0 = G->Score1 = 0; G->PointOwner = -1; G->CapTeam = -1; G->CapProg = 0; G->bOvertime = false; G->Fuse = 0;
	G->TimeLeft = Arena::MatchTime; G->UnlockLeft = Arena::PointUnlock; G->Winner = -1; ScoreAcc = 0;
	for (APlayerState* P : GameState->PlayerArray) if (AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) A->ResetStats();
	for (AArenaCharacter* C : AllChars()) { C->Ult = 0; C->AbilCd = 0; Respawn(C); }
	G->Phase = EArenaPhase::Countdown; G->PhaseT = Arena::Countdown;
}

void AArenaGameMode::Rematch(AArenaPlayerState* PS, bool bSwap)
{
	AArenaGameState* G = AGS();
	if (!G || !IsHost(PS) || G->Phase != EArenaPhase::Ended) return;
	if (bSwap) for (APlayerState* P : GameState->PlayerArray) if (AArenaPlayerState* A = Cast<AArenaPlayerState>(P)) if (!A->bArenaBot) A->Team = 1 - A->Team;
	G->Phase = EArenaPhase::Warmup;
	StartMatch(PS);
}

void AArenaGameMode::BackToWarmup(AArenaPlayerState* PS)
{
	AArenaGameState* G = AGS();
	if (!G || !IsHost(PS)) return;
	RemoveBots();
	G->Phase = EArenaPhase::Warmup; G->Score0 = G->Score1 = 0; G->PointOwner = -1; G->CapProg = 0; G->Winner = -1;
	for (AArenaCharacter* C : AllChars()) Respawn(C);
}

// ============================================================================ tick
void AArenaGameMode::Tick(float Dt)
{
	Super::Tick(Dt);
	AArenaGameState* G = AGS();
	if (!G) return;
	if (G->Phase == EArenaPhase::Countdown)
	{
		G->PhaseT -= Dt;
		if (G->PhaseT <= 0) { G->Phase = EArenaPhase::Playing; G->MC_Announce(ArenaAnnounce::Go, -1); }
	}
	if (bRefill) { bRefill = false; FillBots(); }
	if (G->Phase == EArenaPhase::Ended) return;
	StepChars(Dt);
	StepProjs(Dt);
	StepWaves();
	if (G->Phase == EArenaPhase::Playing) StepCapture(Dt);
}

void AArenaGameMode::StepChars(float Dt)
{
	AArenaGameState* G = AGS();
	const bool bLive = G->Phase == EArenaPhase::Playing || G->Phase == EArenaPhase::Warmup;
	const float T = Now();
	for (AArenaCharacter* C : AllChars())
	{
		if (!C->bAlive)
		{
			if (bLive) { C->RespawnT -= Dt; if (C->RespawnT <= 0) Respawn(C); }
			continue;
		}
		if (C->GetActorLocation().Z < -2000.f) { Damage(C, 9999, 0, TEXT("fell"), false, C->GetActorLocation()); continue; }
		if (C->ProtT > 0) C->ProtT -= Dt;
		if (C->FireCd > 0) C->FireCd -= Dt;
		if (C->AbilCd > 0) C->AbilCd = FMath::Max(0.f, C->AbilCd - Dt);
		if (!bLive) continue;
		C->Ult = FMath::Min(100.f, C->Ult + 0.75f * Dt * (G->Phase == EArenaPhase::Warmup ? 6.f : 1.f));
		if (T - C->LastHurt > Arena::RegenDelay && C->Health < C->Def().Hp) C->Health = FMath::Min(C->Def().Hp, C->Health + Arena::RegenRate * Dt);
		if (C->RecT > 0) UpdateRecording(C, Dt);
		if (C->CastT > 0) { C->CastT -= Dt; if (C->CastT <= 0) ReleaseUlt(C); }
	}
}

// ============================================================================ combat
void AArenaGameMode::Fire(AArenaCharacter* C, int32 Seq, float Yaw, float Pitch, bool bFromClient)
{
	AArenaGameState* G = AGS();
	if (!C || !G || !C->bAlive || C->CastT > 0) return;
	if (G->Phase != EArenaPhase::Playing && G->Phase != EArenaPhase::Warmup) return;
	if (C->FireCd > (bFromClient ? 0.06f : 0.f)) return; // a little slack for jittery packets, never faster than the gun
	const FOpDef& O = C->Def();
	C->FireCd = O.FireInterval;
	if (!FMath::IsFinite(Yaw) || !FMath::IsFinite(Pitch)) return;
	Pitch = FMath::Clamp((float)FRotator::NormalizeAxis(Pitch), -80.f, 80.f);
	FArenaProj P;
	P.Id = NextProj++; P.Owner = C->PlayerId(); P.Team = C->Team; P.Kind = C->Op == EArenaOp::Riptide ? 0 : 1;
	AArenaCharacter::MakeShot(C, Yaw, Pitch, P.P, P.V);
	P.G = O.ProjGravity; P.R = O.ProjRadius; P.Life = O.ProjLife; P.Dmg = O.ProjDmg; P.Bounces = O.Ricochet;
	// lag compensation: test hits against where targets were on the shooter's screen
	if (bFromClient)
		if (const APlayerState* PS = C->GetPlayerState())
			P.Rewind = FMath::Clamp(PS->GetPingInMilliseconds() / 1000.f + 0.05f, 0.f, Arena::MaxRewind);
	Projs.Add(P);
	if (AArenaPlayerState* PS = C->GetPlayerState<AArenaPlayerState>()) PS->Shots++;
	FShotInfo S; S.Id = P.Id; S.Seq = Seq; S.OwnerId = P.Owner; S.Team = (uint8)P.Team; S.Kind = P.Kind; S.Pos = P.P; S.Vel = P.V;
	G->MC_Fire(S);
}

void AArenaGameMode::StepProjs(float Dt)
{
	AArenaGameState* G = AGS();
	const float T = Now();
	const TArray<AArenaCharacter*> Chars = AllChars();
	for (int32 i = Projs.Num() - 1; i >= 0; i--)
	{
		FArenaProj& P = Projs[i];
		P.Life -= Dt;
		P.V.Z -= P.G * Dt;
		const FVector From = P.P, To = P.P + P.V * Dt;
		// world first, to know how far along this step the shot may travel
		FHitResult H; float WorldFrac = 1.f;
		const bool bWorld = GetWorld()->LineTraceSingleByChannel(H, From, To, ECC_Visibility, ShotQuery(GetWorld(), P.Team));
		if (bWorld) WorldFrac = H.Time;
		// players: generous cylinders sampled along the step, at their rewound positions
		AArenaCharacter* Victim = nullptr; FVector HitAt; bool bCrit = false;
		for (int32 s = 0; s <= 4 && !Victim; s++)
		{
			const float F = s / 4.f * WorldFrac;
			const FVector SP = FMath::Lerp(From, To, F);
			for (AArenaCharacter* C : Chars)
			{
				if (!C->bAlive || C->Team == P.Team || C->ProtT > 0) continue;
				const FVector Ctr = P.Rewind > 0 ? C->PosAt(T - P.Rewind) : C->GetActorLocation();
				const float Rr = Arena::PlayerR + 12.f + P.R;
				const float FeetZ = Ctr.Z - Arena::HalfH;
				if (FVector::DistSquared2D(SP, Ctr) > Rr * Rr || SP.Z < FeetZ - P.R || SP.Z > FeetZ + Arena::PlayerH + P.R) continue;
				Victim = C; HitAt = SP; bCrit = SP.Z > FeetZ + Arena::CritHeight;
				break;
			}
		}
		if (Victim)
		{
			const float Dmg = P.Dmg * (bCrit ? Arena::CritMul : 1.f);
			if (AArenaCharacter* Shooter = CharById(P.Owner)) if (AArenaPlayerState* SPS = Shooter->GetPlayerState<AArenaPlayerState>()) { SPS->Hits++; if (bCrit) SPS->Crits++; }
			G->MC_ShotEnd(P.Id, HitAt, Victim->PlayerId(), P.Kind, bCrit, false);
			Damage(Victim, Dmg, P.Owner, P.Kind == 0 ? TEXT("slug") : TEXT("token"), bCrit, HitAt);
			Projs.RemoveAtSwap(i);
			continue;
		}
		if (bWorld)
		{
			if (P.Bounces > 0)
			{
				P.Bounces--;
				P.V = (P.V - 2.f * FVector::DotProduct(P.V, H.ImpactNormal) * H.ImpactNormal) * 0.92f;
				P.P = H.ImpactPoint + H.ImpactNormal * 4.f;
				G->MC_ShotEnd(P.Id, P.P, 0, P.Kind, false, true);
				continue;
			}
			G->MC_ShotEnd(P.Id, H.ImpactPoint, 0, P.Kind, false, false);
			Projs.RemoveAtSwap(i);
			continue;
		}
		P.P = To;
		if (P.Life <= 0) { G->MC_ShotEnd(P.Id, P.P, 0, P.Kind, false, false); Projs.RemoveAtSwap(i); }
	}
}

void AArenaGameMode::Damage(AArenaCharacter* V, float Amount, int32 FromId, const FString& How, bool bCrit, const FVector& At)
{
	AArenaGameState* G = AGS();
	if (!V || !G || !V->bAlive) return;
	if (G->Phase != EArenaPhase::Playing && G->Phase != EArenaPhase::Warmup) return;
	AArenaCharacter* From = FromId > 0 ? CharById(FromId) : nullptr;
	V->Health -= Amount; V->LastHurt = Now();
	AArenaPlayerState* FPS = From ? From->GetPlayerState<AArenaPlayerState>() : nullptr;
	if (From && From != V)
	{
		From->Ult = FMath::Min(100.f, From->Ult + Amount * 0.085f);
		if (FPS) FPS->Damage += FMath::Min((int32)Amount, 400);
	}
	G->MC_Damage(V->PlayerId(), FMath::RoundToInt(Amount), FromId, At, bCrit);
	if (V->Health > 0) return;
	// elimination
	V->Health = 0; V->bAlive = false;
	V->RespawnT = G->Phase == EArenaPhase::Warmup ? 2.f : Arena::RespawnTime;
	V->RecT = 0; V->CastT = 0;
	V->SetActorEnableCollision(false);
	V->GetCharacterMovement()->DisableMovement();
	V->OnRep_Alive();
	int32 Streak = 0;
	if (AArenaPlayerState* VPS = V->GetPlayerState<AArenaPlayerState>()) { VPS->Deaths++; VPS->Streak = 0; }
	if (FPS && From != V) { FPS->Kills++; Streak = ++FPS->Streak; }
	G->MC_Kill(FromId, V->PlayerId(), How, V->GetActorLocation(), Streak);
}

// ============================================================================ abilities
void AArenaGameMode::ActSlip(AArenaCharacter* C)
{
	if (!C || C->Op != EArenaOp::Riptide || !C->bAlive) return;
	if (C->RecT > 0) { FinishRecording(C); return; }
	if (C->AbilCd > 0 || C->CastT > 0) return;
	C->RecT = Arena::StreamRecMax; C->RecPts = { C->Feet() };
	AGS()->MC_Cast(C->PlayerId(), ArenaCast::SlipStart, 0, C->GetActorLocation());
}

void AArenaGameMode::UpdateRecording(AArenaCharacter* C, float Dt)
{
	C->RecT -= Dt;
	if (C->GetCharacterMovement()->IsMovingOnGround() && C->RecPts.Num() && FVector::Dist2D(C->Feet(), C->RecPts.Last()) >= Arena::StreamSample) C->RecPts.Add(C->Feet());
	if (C->RecT <= 0) FinishRecording(C);
}

void AArenaGameMode::FinishRecording(AArenaCharacter* C)
{
	C->RecT = 0;
	float Len = 0;
	for (int32 i = 1; i < C->RecPts.Num(); i++) Len += FVector::Dist2D(C->RecPts[i], C->RecPts[i - 1]);
	AArenaGameState* G = AGS();
	if (Len < Arena::StreamMinLen) { C->AbilCd = 1.5f; G->MC_Cast(C->PlayerId(), ArenaCast::SlipFail, 0, C->GetActorLocation()); return; }
	const FTransform Xf(C->RecPts[0]);
	AStreamActor* S = GetWorld()->SpawnActorDeferred<AStreamActor>(AStreamActor::StaticClass(), Xf);
	for (const FVector& P : C->RecPts) S->Points.Add(P);
	S->Team = C->Team; S->T0 = Now() + 0.3f; S->T1 = S->T0 + Arena::StreamLife;
	UGameplayStatics::FinishSpawningActor(S, Xf);
	C->AbilCd = Arena::Op(EArenaOp::Riptide).AbilityCd;
	G->MC_Cast(C->PlayerId(), ArenaCast::SlipRelease, 0, C->GetActorLocation());
}

void AArenaGameMode::ActBumper(AArenaCharacter* C, const FVector& Pos, float Yaw)
{
	if (!C || C->Op != EArenaOp::Clank || !C->bAlive || C->AbilCd > 0 || C->CastT > 0) return;
	if (Pos.ContainsNaN() || !FMath::IsFinite(Yaw)) return;
	if (FVector::Dist2D(Pos, C->Feet()) > Arena::BumperRange + 150.f) return;
	FCollisionQueryParams Q = ShotQuery(GetWorld(), C->Team);
	FHitResult H;
	if (!GetWorld()->LineTraceSingleByChannel(H, Pos + FVector(0, 0, 70), Pos - FVector(0, 0, 200), ECC_Visibility, Q) || H.ImpactNormal.Z < 0.7f) return;
	if (GetWorld()->LineTraceTestByChannel(H.ImpactPoint + FVector(0, 0, 10), H.ImpactPoint + FVector(0, 0, 220), ECC_Visibility, Q)) return;
	for (TActorIterator<ABumperActor> It(GetWorld()); It; ++It) if (It->OwnerId == C->PlayerId()) It->Destroy();
	const FTransform Xf(H.ImpactPoint);
	ABumperActor* B = GetWorld()->SpawnActorDeferred<ABumperActor>(ABumperActor::StaticClass(), Xf);
	B->Team = C->Team; B->OwnerId = C->PlayerId(); B->Dir = FRotator(0, Yaw, 0).Vector(); B->T1 = Now() + Arena::BumperLife;
	UGameplayStatics::FinishSpawningActor(B, Xf);
	C->AbilCd = Arena::Op(EArenaOp::Clank).AbilityCd;
	AGS()->MC_Cast(C->PlayerId(), ArenaCast::Bumper, 0, H.ImpactPoint);
}

void AArenaGameMode::ActUlt(AArenaCharacter* C)
{
	if (!C || !C->bAlive || C->Ult < 100.f || C->CastT > 0) return;
	if (C->RecT > 0) FinishRecording(C);
	C->Ult = 0; C->CastKind = (uint8)C->Op;
	C->CastT = C->Op == EArenaOp::Riptide ? Arena::WaveCast : Arena::PinCast;
	AGS()->MC_Cast(C->PlayerId(), ArenaCast::UltCharge, 0, C->GetActorLocation());
}

void AArenaGameMode::ReleaseUlt(AArenaCharacter* C)
{
	C->CastT = 0;
	AArenaGameState* G = AGS();
	const FVector F = FRotator(0, C->GetControlRotation().Yaw, 0).Vector();
	if (C->Op == EArenaOp::Riptide)
	{
		const FVector O = C->Feet() - F * 120.f;
		const FTransform Xf(F.Rotation(), O);
		AWaveActor* W = GetWorld()->SpawnActorDeferred<AWaveActor>(AWaveActor::StaticClass(), Xf);
		W->Team = C->Team; W->OwnerId = C->PlayerId(); W->Origin = O; W->Dir = F; W->T0 = Now(); W->T1 = Now() + Arena::WaveLife; W->CrestZ = O.Z;
		UGameplayStatics::FinishSpawningActor(W, Xf);
	}
	else
	{
		TSharedPtr<TMap<int32, int32>> Shared = MakeShared<TMap<int32, int32>>();
		for (int32 k = -1; k <= 1; k++)
		{
			const FVector D = F.RotateAngleAxis(FMath::RadiansToDegrees(k * Arena::PinSpread), FVector::UpVector);
			const FVector P = C->Feet() + D * 130.f + FVector(0, 0, Arena::PinR + 40.f);
			APinballActor* B = GetWorld()->SpawnActorDeferred<APinballActor>(APinballActor::StaticClass(), FTransform(P));
			B->Team = C->Team; B->OwnerId = C->PlayerId(); B->Vel = D * Arena::PinSpeed + FVector(0, 0, 300.f); B->T1 = Now() + Arena::PinLife; B->SharedHits = Shared;
			UGameplayStatics::FinishSpawningActor(B, FTransform(P));
		}
	}
	G->MC_Cast(C->PlayerId(), ArenaCast::UltRelease, 0, C->GetActorLocation());
}

void AArenaGameMode::StepWaves()
{
	AArenaGameState* G = AGS();
	const float T = Now();
	for (TActorIterator<AWaveActor> It(GetWorld()); It; ++It)
	{
		AWaveActor* W = *It;
		if (!W->Active(T)) continue;
		const FVector F = W->Front(T);
		FCollisionQueryParams Q = ShotQuery(GetWorld(), -1);
		FHitResult H;
		if (GetWorld()->LineTraceSingleByChannel(H, FVector(F.X, F.Y, W->CrestZ + 130.f), FVector(F.X, F.Y, W->CrestZ - 400.f), ECC_Visibility, Q))
			W->CrestZ = FMath::Lerp(W->CrestZ, (float)H.ImpactPoint.Z, 0.2f);
		// a tall wall dead ahead breaks the wave
		const FVector D(W->Dir.X, W->Dir.Y, 0);
		if (T - W->T0 > 0.15f && GetWorld()->LineTraceTestByChannel(FVector(F.X, F.Y, W->CrestZ + 160.f), FVector(F.X, F.Y, W->CrestZ + 160.f) + D * 120.f, ECC_Visibility, Q))
		{
			W->T1 = T;
			G->MC_Splash(FVector(F.X, F.Y, W->CrestZ), 1.2f, 0);
			continue;
		}
		for (AArenaCharacter* C : AllChars())
		{
			if (!C->bAlive || C->Team == W->Team || W->HitIds.Contains(C->PlayerId()) || !W->InWave(C->Feet(), T)) continue;
			W->HitIds.Add(C->PlayerId());
			C->LaunchCharacter(FVector(D.X * Arena::WaveSpeed, D.Y * Arena::WaveSpeed, Arena::WavePop), true, true);
			Damage(C, Arena::WaveDmg, W->OwnerId, TEXT("wave"), false, C->GetActorLocation());
		}
	}
}

void AArenaGameMode::PinballTouch(APinballActor* Ball)
{
	AArenaGameState* G = AGS();
	const float T = Now();
	const FVector B = Ball->GetActorLocation();
	for (AArenaCharacter* C : AllChars())
	{
		if (!C->bAlive || C->Team == Ball->Team || C->ProtT > 0) continue;
		const FVector D = C->GetActorLocation() - B;
		if (FVector2D(D.X, D.Y).SizeSquared() > FMath::Square(Arena::PinR + Arena::PlayerR + 15.f) || FMath::Abs(D.Z) > 150.f) continue;
		const int32 Id = C->PlayerId();
		if (Ball->Rehit.FindRef(Id) > T) continue;
		Ball->Rehit.Add(Id, T + Arena::PinRehit);
		const FVector N = FVector(D.X, D.Y, 0).GetSafeNormal();
		const float Dn = FVector::DotProduct(Ball->Vel, N);
		if (Dn > 0) Ball->Vel -= 2.f * Dn * N;
		C->LaunchCharacter(N * Arena::PinKnock + FVector(0, 0, 550.f), true, true);
		if (!Ball->SharedHits.IsValid()) Ball->SharedHits = MakeShared<TMap<int32, int32>>();
		int32& Hits = Ball->SharedHits->FindOrAdd(Id);
		const bool bCapped = Hits >= Arena::PinHitCap; // cap repeated hits: later contacts only nudge
		if (!bCapped) { Hits++; Damage(C, Arena::PinDmg, Ball->OwnerId, TEXT("pinball"), false, B); }
		G->MC_PinHit(B + N * Arena::PinR, Id, !bCapped);
	}
}

// ============================================================================ objective
void AArenaGameMode::StepCapture(float Dt)
{
	AArenaGameState* G = AGS();
	G->TimeLeft = FMath::Max(0.f, G->TimeLeft - Dt);
	if (G->UnlockLeft > 0) { G->UnlockLeft -= Dt; if (G->UnlockLeft <= 0) G->MC_Announce(ArenaAnnounce::Unlock, -1); return; }
	int32 N[2] = { 0, 0 };
	for (AArenaCharacter* C : AllChars())
	{
		if (!C->bAlive || !ArenaMap::InCapture(C->Feet())) continue;
		N[C->Team]++;
		if (AArenaPlayerState* PS = C->GetPlayerState<AArenaPlayerState>()) PS->CapTime += Dt;
	}
	G->N0 = N[0]; G->N1 = N[1];
	const int32 Lead = N[0] > N[1] ? 0 : N[1] > N[0] ? 1 : -1;
	const bool bEqual = N[0] == N[1] && N[0] > 0; // equal presence pauses everything
	if (!bEqual)
	{
		if (Lead >= 0 && Lead != G->PointOwner)
		{
			if (G->CapTeam != Lead && G->CapProg > 0) { G->CapProg -= Dt / 1.2f; if (G->CapProg <= 0) { G->CapProg = 0; G->CapTeam = Lead; } }
			else
			{
				G->CapTeam = Lead;
				G->CapProg += (Dt / Arena::CaptureTime) * (1.f + 0.35f * (FMath::Abs(N[0] - N[1]) - 1));
				if (G->CapProg >= 1.f)
				{
					G->PointOwner = Lead; G->CapProg = 0; G->CapTeam = -1; ScoreAcc = 0;
					G->bOvertime = false;
					G->MC_Announce(ArenaAnnounce::Captured, Lead);
				}
			}
		}
		else if (G->CapProg > 0)
		{
			G->CapProg -= Dt / (Lead == G->PointOwner && Lead >= 0 ? 1.5f : 4.f);
			if (G->CapProg <= 0) { G->CapProg = 0; G->CapTeam = -1; }
		}
	}
	if (G->PointOwner >= 0)
	{
		const int32 O = G->PointOwner;
		const bool bEnemyOn = N[1 - O] > 0 || (G->CapTeam == 1 - O && G->CapProg > 0.02f);
		int32& S = O == 0 ? G->Score0 : G->Score1;
		ScoreAcc += Dt;
		if (ScoreAcc >= Arena::ScorePeriod)
		{
			ScoreAcc -= Arena::ScorePeriod;
			if (S < Arena::ScoreToWin - 1) S++;
			else if (!bEnemyOn && !G->bOvertime) S = Arena::ScoreToWin;
			else if (!G->bOvertime) { G->bOvertime = true; G->Fuse = Arena::OvertimeFuse; G->MC_Announce(ArenaAnnounce::Overtime, -1); }
		}
		if (G->bOvertime)
		{
			if (bEnemyOn) G->Fuse = Arena::OvertimeFuse; else G->Fuse -= Dt;
			if (G->Fuse <= 0)
			{
				if (S >= Arena::ScoreToWin - 1) S = Arena::ScoreToWin;
				G->bOvertime = false;
				if (G->TimeLeft <= 0) { End(Leader()); return; }
			}
		}
		if (S >= Arena::ScoreToWin) { End(O); return; }
	}
	if (G->TimeLeft <= 0 && !G->bOvertime)
	{
		// time: an active contest earns overtime, otherwise the leader takes it
		if (G->CapProg > 0.02f || (N[0] > 0 && N[1] > 0)) { G->bOvertime = true; G->Fuse = Arena::OvertimeFuse; G->MC_Announce(ArenaAnnounce::Overtime, -1); }
		else End(Leader());
	}
}

int32 AArenaGameMode::Leader() const
{
	const AArenaGameState* G = AGS();
	return G->Score0 > G->Score1 ? 0 : G->Score1 > G->Score0 ? 1 : G->PointOwner;
}

void AArenaGameMode::End(int32 Winner)
{
	AArenaGameState* G = AGS();
	G->Winner = Winner; G->Phase = EArenaPhase::Ended; G->bOvertime = false;
	G->MC_Announce(ArenaAnnounce::End, Winner);
	Projs.Reset();
	UE_LOG(LogTemp, Log, TEXT("match over: winner %d, %d-%d"), Winner, G->Score0, G->Score1);
}
