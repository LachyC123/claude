// Canvas HUD: score and objective, health and cooldowns, crosshair with hitmarkers, popping damage
// numbers, kill feed, streak stamps, screen flashes, hurt direction, nameplates, scoreboard, end screen.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "ArenaHUD.generated.h"

class AArenaCharacter; class AArenaGameState; class AArenaFx; class UFont;

UCLASS()
class AFTERGLOWARENA_API AArenaHUD : public AHUD
{
	GENERATED_BODY()
public:
	virtual void DrawHUD() override;

private:
	float S = 1.f; // 1080p-relative scale
	float W = 0, H = 0;
	UFont* Big() const;
	UFont* Small() const;
	void Text(const FString& T, float X, float Y, const FLinearColor& C, float Scale, bool bCentre = true, bool bBig = true, bool bShadow = true);
	void Box(float X, float Y, float BW, float BH, const FLinearColor& C);
	void Bar(float X, float Y, float BW, float BH, float Frac, const FLinearColor& Fill, const FLinearColor& Back);

	void DrawTop(const AArenaGameState* G, int32 MyTeam);
	void DrawSelf(const AArenaCharacter* C);
	void DrawCrosshair(const AArenaCharacter* C, const AArenaFx* Fx);
	void DrawWorldText(const AArenaCharacter* Me, const AArenaFx* Fx);
	void DrawFeed(const AArenaFx* Fx);
	void DrawBanners(const AArenaGameState* G, const AArenaCharacter* C, const AArenaFx* Fx, int32 MyTeam);
	void DrawScreenFx(const AArenaCharacter* C, const AArenaFx* Fx);
	void DrawBoard(const AArenaGameState* G, int32 MyTeam);
};
