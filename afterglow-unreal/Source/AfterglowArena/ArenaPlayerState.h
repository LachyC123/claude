#pragma once
#include "CoreMinimal.h"
#include "GameFramework/PlayerState.h"
#include "ArenaTypes.h"
#include "ArenaPlayerState.generated.h"

UCLASS()
class AFTERGLOWARENA_API AArenaPlayerState : public APlayerState
{
	GENERATED_BODY()
public:
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(Replicated) int32 Team = 0;
	UPROPERTY(Replicated) EArenaOp Op = EArenaOp::Riptide;
	UPROPERTY(Replicated) int32 Kills = 0;
	UPROPERTY(Replicated) int32 Deaths = 0;
	UPROPERTY(Replicated) int32 Damage = 0;
	UPROPERTY(Replicated) int32 Crits = 0;
	UPROPERTY(Replicated) float CapTime = 0;
	UPROPERTY(Replicated) bool bArenaBot = false;
	UPROPERTY(Replicated) bool bHost = false;

	/** kills since last death (server) */
	int32 Streak = 0;
	/** shots fired / landed, for the end-of-match accuracy stat */
	UPROPERTY(Replicated) int32 Shots = 0;
	UPROPERTY(Replicated) int32 Hits = 0;

	void ResetStats() { Kills = Deaths = Damage = Crits = Shots = Hits = Streak = 0; CapTime = 0; }
};
