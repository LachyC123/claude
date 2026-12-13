// Server authority: match flow, scoring, projectiles (with lag compensation and crits), abilities, bots.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ArenaTypes.h"
#include "ArenaGameMode.generated.h"

class AArenaCharacter; class AArenaPlayerState; class AArenaGameState; class APinballActor;

struct FArenaProj
{
	int32 Id = 0; int32 Owner = 0; int32 Team = 0; uint8 Kind = 0;
	FVector P, V; float G = 0, R = 0, Life = 0, Dmg = 0, Rewind = 0; int32 Bounces = 0;
};

UCLASS()
class AFTERGLOWARENA_API AArenaGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	AArenaGameMode();
	virtual void InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage) override;
	virtual void InitGameState() override;
	virtual FString InitNewPlayer(APlayerController* NewPlayerController, const FUniqueNetIdRepl& UniqueId, const FString& Options, const FString& Portal) override;
	virtual void HandleStartingNewPlayer_Implementation(APlayerController* NewPlayer) override;
	virtual void Logout(AController* Exiting) override;
	virtual void Tick(float Dt) override;

	/** query params for shots and aim traces: ignores all pawns and the shooter team's own gates */
	static FCollisionQueryParams ShotQuery(UWorld* W, int32 Team);

	// ---- combat + abilities (called by characters' server RPCs and by bots) ----
	void Fire(AArenaCharacter* C, int32 Seq, float Yaw, float Pitch, bool bFromClient);
	void ActSlip(AArenaCharacter* C);
	void ActBumper(AArenaCharacter* C, const FVector& Pos, float Yaw);
	void ActUlt(AArenaCharacter* C);
	void PinballTouch(APinballActor* Ball);
	void Damage(AArenaCharacter* Victim, float Amount, int32 FromId, const FString& How, bool bCrit, const FVector& At);

	// ---- lobby / flow (validated: host only where it matters) ----
	void SetOp(AArenaPlayerState* PS, EArenaOp Op);
	void SwapTeam(AArenaPlayerState* PS);
	void SetRules(AArenaPlayerState* PS, int32 TeamSize, bool bBots, int32 Difficulty);
	void StartMatch(AArenaPlayerState* PS);
	void Rematch(AArenaPlayerState* PS, bool bSwap);
	void BackToWarmup(AArenaPlayerState* PS);

	AArenaGameState* AGS() const;
	AArenaCharacter* CharById(int32 Id) const;
	TArray<AArenaCharacter*> AllChars() const;
	float Now() const;

private:
	void SpawnFor(AController* C);
	void Respawn(AArenaCharacter* C);
	void FillBots();
	void RemoveBots();
	void StepChars(float Dt);
	void StepProjs(float Dt);
	void StepWaves();
	void StepCapture(float Dt);
	void UpdateRecording(AArenaCharacter* C, float Dt);
	void FinishRecording(AArenaCharacter* C);
	void ReleaseUlt(AArenaCharacter* C);
	void End(int32 Winner);
	int32 Leader() const;
	bool IsHost(const AArenaPlayerState* PS) const;
	int32 TeamCount(int32 Team, bool bHumansOnly) const;
	FString BotName() const;

	TArray<FArenaProj> Projs;
	int32 NextProj = 1;
	float ScoreAcc = 0;
	bool bRefill = false;
	int32 OptTeamSize = 3; bool bOptBots = true; int32 OptDiff = 1;
};
