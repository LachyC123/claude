#include "ArenaGameState.h"
#include "ArenaWorld.h"
#include "ArenaFx.h"
#include "Net/UnrealNetwork.h"
#include "Engine/World.h"

AArenaGameState::AArenaGameState()
{
	PrimaryActorTick.bCanEverTick = false;
}

void AArenaGameState::BeginPlay()
{
	Super::BeginPlay();
	UWorld* W = GetWorld();
	FActorSpawnParameters P; P.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	// The arena is built locally on every machine (server needs its collision, clients need its looks),
	// so nothing about the level has to travel over the network.
	if (!AArenaWorld::Get(this)) W->SpawnActor<AArenaWorld>(AArenaWorld::StaticClass(), FTransform::Identity, P);
	if (GetNetMode() != NM_DedicatedServer && !AArenaFx::Get(this)) W->SpawnActor<AArenaFx>(AArenaFx::StaticClass(), FTransform::Identity, P);
}

void AArenaGameState::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(AArenaGameState, Phase);
	DOREPLIFETIME(AArenaGameState, PhaseT);
	DOREPLIFETIME(AArenaGameState, Score0);
	DOREPLIFETIME(AArenaGameState, Score1);
	DOREPLIFETIME(AArenaGameState, PointOwner);
	DOREPLIFETIME(AArenaGameState, CapTeam);
	DOREPLIFETIME(AArenaGameState, CapProg);
	DOREPLIFETIME(AArenaGameState, N0);
	DOREPLIFETIME(AArenaGameState, N1);
	DOREPLIFETIME(AArenaGameState, bOvertime);
	DOREPLIFETIME(AArenaGameState, Fuse);
	DOREPLIFETIME(AArenaGameState, TimeLeft);
	DOREPLIFETIME(AArenaGameState, UnlockLeft);
	DOREPLIFETIME(AArenaGameState, Winner);
	DOREPLIFETIME(AArenaGameState, Round);
	DOREPLIFETIME(AArenaGameState, TeamSize);
	DOREPLIFETIME(AArenaGameState, bBots);
	DOREPLIFETIME(AArenaGameState, Difficulty);
}

// Every event lands here on every machine (listen host included) and becomes feedback locally.
void AArenaGameState::MC_Fire_Implementation(const FShotInfo& S) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnFire(S); }
void AArenaGameState::MC_ShotEnd_Implementation(int32 Id, FVector_NetQuantize10 Pos, int32 VictimId, uint8 Kind, bool bCrit, bool bBounce) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnShotEnd(Id, Pos, VictimId, Kind, bCrit, bBounce); }
void AArenaGameState::MC_Damage_Implementation(int32 VictimId, int32 Amount, int32 FromId, FVector_NetQuantize10 Pos, bool bCrit) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnDamage(VictimId, Amount, FromId, Pos, bCrit); }
void AArenaGameState::MC_Kill_Implementation(int32 KillerId, int32 VictimId, const FString& How, FVector_NetQuantize10 Pos, int32 Streak) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnKill(KillerId, VictimId, How, Pos, Streak); }
void AArenaGameState::MC_Cast_Implementation(int32 PlayerId, uint8 What, int32 PhaseIdx, FVector_NetQuantize10 Pos) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnCast(PlayerId, What, PhaseIdx, Pos); }
void AArenaGameState::MC_Bump_Implementation(FVector_NetQuantize10 Pos, int32 PlayerId, float Power) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnBump(Pos, PlayerId, Power); }
void AArenaGameState::MC_PinHit_Implementation(FVector_NetQuantize10 Pos, int32 VictimId, bool bDamage) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnPinHit(Pos, VictimId, bDamage); }
void AArenaGameState::MC_Splash_Implementation(FVector_NetQuantize10 Pos, float Size, uint8 Kind) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnSplash(Pos, Size, Kind); }
void AArenaGameState::MC_Announce_Implementation(uint8 What, int32 Team) { if (AArenaFx* F = AArenaFx::Get(this)) F->OnAnnounce(What, Team); }
