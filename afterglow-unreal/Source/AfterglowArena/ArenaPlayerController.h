// Local input (Enhanced Input, built in code so no assets are needed), lobby commands to the server,
// and the Slate menu: name, operator, host / join, rules and settings.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "ArenaTypes.h"
#include "InputActionValue.h"
#include "ArenaPlayerController.generated.h"

class UInputAction; class UInputMappingContext; class AArenaCharacter; class SWidget;

UCLASS()
class AFTERGLOWARENA_API AArenaPlayerController : public APlayerController
{
	GENERATED_BODY()
public:
	AArenaPlayerController();
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type R) override;
	virtual void SetupInputComponent() override;

	// ---- lobby commands (validated by the game mode) ----
	UFUNCTION(Server, Reliable) void Server_SetOp(EArenaOp Op);
	UFUNCTION(Server, Reliable) void Server_SwapTeam();
	UFUNCTION(Server, Reliable) void Server_SetRules(int32 TeamSize, bool bBots, int32 Difficulty);
	UFUNCTION(Server, Reliable) void Server_Start();
	UFUNCTION(Server, Reliable) void Server_Rematch(bool bSwap);
	UFUNCTION(Server, Reliable) void Server_Warmup();

	bool bScoreboard = false;
	bool IsMenuOpen() const { return MenuWidget.IsValid(); }
	void OpenMenu();
	void CloseMenu();

	// menu actions
	void HostGame(int32 TeamSize, bool bBots, int32 Difficulty);
	void JoinGame(const FString& Address);
	void PickOp(EArenaOp Op);

private:
	AArenaCharacter* Char() const;
	void Move(const FInputActionValue& V);
	void Look(const FInputActionValue& V);
	void Wheel(const FInputActionValue& V);
	void JumpStart(); void JumpStop();
	void FireStart(); void FireStop();
	void AbilStart(); void AbilStop(); void AbilCancel();
	void Ult();
	void ScoreOn(); void ScoreOff();
	void ToggleMenu();
	void Op1(); void Op2(); void Swap(); void Start(); void Rematch(); void SwapRematch(); void Warmup();
	FString TravelOptions() const;

	UPROPERTY() TObjectPtr<UInputMappingContext> Ctx;
	UPROPERTY() TArray<TObjectPtr<UInputAction>> Actions;
	TSharedPtr<SWidget> MenuWidget;
};
