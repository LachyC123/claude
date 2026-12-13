// Bot brain, ported from the tested web build: perception with line of sight, retreat when hurt,
// route preferences, path following over the arena nav graph, imperfect aim, strafing, abilities.
#pragma once
#include "CoreMinimal.h"
#include "AIController.h"
#include "ArenaBot.generated.h"

class AArenaCharacter; class AArenaGameMode;

UCLASS()
class AFTERGLOWARENA_API AArenaBot : public AAIController
{
	GENERATED_BODY()
public:
	AArenaBot();
	virtual void Tick(float Dt) override;
	virtual void OnPossess(APawn* P) override;

	int32 Difficulty = 1;

private:
	void Think(AArenaCharacter* C, AArenaGameMode* GM, float Dt);
	void SetPath(AArenaCharacter* C, int32 Goal);
	void UseSignatureOnRoute(AArenaCharacter* C, AArenaGameMode* GM, const FVector& Next);
	bool Los(const FVector& A, const FVector& B, int32 Team) const;

	FName Mode = TEXT("objective");
	TArray<int32> Path; int32 Pi = 0;
	FName Route = TEXT("pool");
	float Yaw = 0, Pitch = 0;
	int32 TargetId = 0; float SeenT = 0, LostT = -99, PercT = 0;
	float Strafe = 1, StrafeT = 0;
	float Dwell = 0;
	float StuckT = 0; int32 StuckN = 0; FVector LastPos = FVector::ZeroVector; float JumpT = 0, SideT = 0;
	float Noise = 0, NoiseV = 0;
	bool bFresh = true; bool bWasAlive = false;
	float PerchT = 0;
};
