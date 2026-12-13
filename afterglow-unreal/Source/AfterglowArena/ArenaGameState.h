// Replicated match state + the event multicasts every client turns into feedback (FX, sound, HUD).
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameStateBase.h"
#include "ArenaTypes.h"
#include "ArenaGameState.generated.h"

class AStreamActor; class ABumperActor; class AWaveActor;

/** A shot as every client draws it. Owner matches its local "ghost" twin by Seq. */
USTRUCT()
struct FShotInfo
{
	GENERATED_BODY()
	UPROPERTY() int32 Id = 0;
	UPROPERTY() int32 Seq = 0;
	UPROPERTY() int32 OwnerId = 0;
	UPROPERTY() uint8 Team = 0;
	UPROPERTY() uint8 Kind = 0; // 0 slug (Riptide), 1 token (Clank)
	UPROPERTY() FVector_NetQuantize10 Pos;
	UPROPERTY() FVector_NetQuantize10 Vel;
};

UCLASS()
class AFTERGLOWARENA_API AArenaGameState : public AGameStateBase
{
	GENERATED_BODY()
public:
	AArenaGameState();
	virtual void BeginPlay() override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(Replicated) EArenaPhase Phase = EArenaPhase::Warmup;
	UPROPERTY(Replicated) float PhaseT = 0;
	UPROPERTY(Replicated) int32 Score0 = 0;
	UPROPERTY(Replicated) int32 Score1 = 0;
	UPROPERTY(Replicated) int32 PointOwner = -1;
	UPROPERTY(Replicated) int32 CapTeam = -1;
	UPROPERTY(Replicated) float CapProg = 0;
	UPROPERTY(Replicated) int32 N0 = 0;
	UPROPERTY(Replicated) int32 N1 = 0;
	UPROPERTY(Replicated) bool bOvertime = false;
	UPROPERTY(Replicated) float Fuse = 0;
	UPROPERTY(Replicated) float TimeLeft = Arena::MatchTime;
	UPROPERTY(Replicated) float UnlockLeft = Arena::PointUnlock;
	UPROPERTY(Replicated) int32 Winner = -1;
	UPROPERTY(Replicated) int32 Round = 0;
	UPROPERTY(Replicated) int32 TeamSize = 3;
	UPROPERTY(Replicated) bool bBots = true;
	UPROPERTY(Replicated) int32 Difficulty = 1;

	int32 Score(int32 T) const { return T == 0 ? Score0 : Score1; }
	bool IsFrozen() const { return Phase == EArenaPhase::Countdown || Phase == EArenaPhase::Ended; }
	float Now() const { return GetServerWorldTimeSeconds(); }

	// live entities (registered on every machine by the entities themselves)
	TArray<TWeakObjectPtr<AStreamActor>> Streams;
	TArray<TWeakObjectPtr<ABumperActor>> Bumpers;
	TArray<TWeakObjectPtr<AWaveActor>> Waves;

	// ---- events: all clients ----
	UFUNCTION(NetMulticast, Reliable) void MC_Fire(const FShotInfo& S);
	UFUNCTION(NetMulticast, Unreliable) void MC_ShotEnd(int32 Id, FVector_NetQuantize10 Pos, int32 VictimId, uint8 Kind, bool bCrit, bool bBounce);
	UFUNCTION(NetMulticast, Unreliable) void MC_Damage(int32 VictimId, int32 Amount, int32 FromId, FVector_NetQuantize10 Pos, bool bCrit);
	UFUNCTION(NetMulticast, Reliable) void MC_Kill(int32 KillerId, int32 VictimId, const FString& How, FVector_NetQuantize10 Pos, int32 Streak);
	UFUNCTION(NetMulticast, Reliable) void MC_Cast(int32 PlayerId, uint8 What, int32 PhaseIdx, FVector_NetQuantize10 Pos);
	UFUNCTION(NetMulticast, Unreliable) void MC_Bump(FVector_NetQuantize10 Pos, int32 PlayerId, float Power);
	UFUNCTION(NetMulticast, Unreliable) void MC_PinHit(FVector_NetQuantize10 Pos, int32 VictimId, bool bDamage);
	UFUNCTION(NetMulticast, Unreliable) void MC_Splash(FVector_NetQuantize10 Pos, float Size, uint8 Kind);
	UFUNCTION(NetMulticast, Reliable) void MC_Announce(uint8 What, int32 Team);
};

/** MC_Cast "What" */
namespace ArenaCast { enum : uint8 { SlipStart, SlipRelease, SlipFail, Bumper, UltCharge, UltRelease, Spawn, Jump, Land }; }
/** MC_Announce "What" */
namespace ArenaAnnounce { enum : uint8 { Unlock, Captured, Overtime, End, Go }; }
