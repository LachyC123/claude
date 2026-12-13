#include "ArenaHUD.h"
#include "ArenaCharacter.h"
#include "ArenaGameState.h"
#include "ArenaPlayerState.h"
#include "ArenaPlayerController.h"
#include "ArenaFx.h"
#include "ArenaTypes.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Engine/Font.h"
#include "EngineUtils.h"
#include "Camera/PlayerCameraManager.h"

namespace
{
	const FLinearColor Cream(1.f, 0.95f, 0.82f), Gold(1.f, 0.8f, 0.2f), Coral(1.f, 0.38f, 0.3f), Ink(0.02f, 0.03f, 0.06f, 0.7f);
	FLinearColor TeamLin(int32 T) { return T < 0 ? Cream : FLinearColor(Arena::TeamFColor(T)); }
	FLinearColor A(FLinearColor C, float Alpha) { C.A *= Alpha; return C; }
	FString Clock(float Secs) { const int32 T = FMath::Max(0, FMath::CeilToInt(Secs)); return FString::Printf(TEXT("%d:%02d"), T / 60, T % 60); }
	float Pop(float Age, float In = 0.12f) { return Age < In ? 1.f + 0.6f * (1.f - Age / In) : 1.f; } // overshoot scale-in
}

UFont* AArenaHUD::Big() const { return GEngine->GetLargeFont(); }
UFont* AArenaHUD::Small() const { return GEngine->GetMediumFont(); }

void AArenaHUD::Text(const FString& T, float X, float Y, const FLinearColor& C, float Scale, bool bCentre, bool bBig, bool bShadow)
{
	UFont* F = bBig ? Big() : Small();
	float TW = 0, TH = 0; GetTextSize(T, TW, TH, F, Scale * S);
	const float PX = bCentre ? X - TW * 0.5f : X, PY = bCentre ? Y - TH * 0.5f : Y;
	if (bShadow) DrawText(T, FLinearColor(0, 0, 0, 0.75f * C.A), PX + 2.f * S, PY + 2.f * S, F, Scale * S);
	DrawText(T, C, PX, PY, F, Scale * S);
}
void AArenaHUD::Box(float X, float Y, float BW, float BH, const FLinearColor& C) { DrawRect(C, X, Y, BW, BH); }
void AArenaHUD::Bar(float X, float Y, float BW, float BH, float Frac, const FLinearColor& Fill, const FLinearColor& Back)
{
	Box(X, Y, BW, BH, Back);
	Box(X, Y, BW * FMath::Clamp(Frac, 0.f, 1.f), BH, Fill);
}

void AArenaHUD::DrawHUD()
{
	Super::DrawHUD();
	if (!Canvas) return;
	W = Canvas->ClipX; H = Canvas->ClipY; S = H / 1080.f;
	const AArenaGameState* G = GetWorld()->GetGameState<AArenaGameState>();
	const AArenaPlayerController* PC = Cast<AArenaPlayerController>(GetOwningPlayerController());
	if (!G || !PC) return;
	const AArenaCharacter* C = Cast<AArenaCharacter>(PC->GetPawn());
	const AArenaPlayerState* PS = PC->GetPlayerState<AArenaPlayerState>();
	const int32 MyTeam = PS ? PS->Team : 0;
	const AArenaFx* Fx = AArenaFx::Get(this);

	if (Fx) DrawScreenFx(C, Fx);
	DrawWorldText(C, Fx);
	DrawTop(G, MyTeam);
	if (C) { DrawSelf(C); DrawCrosshair(C, Fx); }
	if (Fx) DrawFeed(Fx);
	DrawBanners(G, C, Fx, MyTeam);
	if (PC->bScoreboard || G->Phase == EArenaPhase::Ended) DrawBoard(G, MyTeam);
}

// ---------------------------------------------------------------------------- top bar
void AArenaHUD::DrawTop(const AArenaGameState* G, int32 MyTeam)
{
	const float Cx = W * 0.5f, Y = 22.f * S;
	const float Pw = 230.f * S, Ph = 40.f * S;
	// score plates: yours on the left
	for (int32 Side = 0; Side < 2; Side++)
	{
		const int32 T = Side == 0 ? MyTeam : 1 - MyTeam;
		const float X = Side == 0 ? Cx - 70.f * S - Pw : Cx + 70.f * S;
		Box(X, Y, Pw, Ph, Ink);
		const float F = G->Score(T) / (float)Arena::ScoreToWin;
		const float Fw = Pw * F;
		Box(Side == 0 ? X + Pw - Fw : X, Y, Fw, Ph, A(TeamLin(T), 0.85f));
		Text(FString::FromInt(G->Score(T)), Side == 0 ? X + 34.f * S : X + Pw - 34.f * S, Y + Ph * 0.5f, FLinearColor::White, 1.5f);
		Text(Side == 0 ? TEXT("YOU") : TEXT("THEM"), Side == 0 ? X + Pw - 34.f * S : X + 34.f * S, Y + Ph * 0.5f, A(FLinearColor::White, 0.8f), 0.8f, true, false);
	}
	// clock and point state
	Box(Cx - 66.f * S, Y - 6.f * S, 132.f * S, Ph + 12.f * S, FLinearColor(0.03f, 0.04f, 0.08f, 0.9f));
	FString Mid; FLinearColor MidC = Cream;
	if (G->Phase == EArenaPhase::Warmup) { Mid = TEXT("WARMUP"); MidC = Gold; }
	else if (G->bOvertime) { Mid = TEXT("OVERTIME"); MidC = FMath::Fmod(GetWorld()->GetTimeSeconds(), 0.5f) < 0.25f ? Coral : Gold; }
	else Mid = Clock(G->TimeLeft);
	Text(Mid, Cx, Y + Ph * 0.5f, MidC, G->bOvertime || G->Phase == EArenaPhase::Warmup ? 1.0f : 1.6f);

	if (G->Phase != EArenaPhase::Playing) return;
	// the point
	const float By = Y + Ph + 16.f * S, Bw = 300.f * S, Bh = 12.f * S;
	if (G->UnlockLeft > 0) { Text(FString::Printf(TEXT("POINT UNLOCKS IN %d"), FMath::CeilToInt(G->UnlockLeft)), Cx, By + 8.f * S, Cream, 0.9f, true, false); return; }
	const int32 Own = G->PointOwner;
	FString State = Own < 0 ? TEXT("THE POOL IS NEUTRAL") : Own == MyTeam ? TEXT("YOU HOLD THE POOL") : TEXT("THEY HOLD THE POOL");
	FLinearColor StC = TeamLin(Own);
	const bool bContested = G->N0 > 0 && G->N1 > 0;
	if (bContested) { State = TEXT("CONTESTED"); StC = Gold; }
	Text(State, Cx, By + 6.f * S, StC, 0.9f, true, false);
	if (G->CapProg > 0.f)
	{
		Bar(Cx - Bw * 0.5f, By + 22.f * S, Bw, Bh, G->CapProg, TeamLin(G->CapTeam), Ink);
		Text(G->CapTeam == MyTeam ? TEXT("CAPTURING") : TEXT("ENEMY CAPTURING"), Cx, By + 46.f * S, TeamLin(G->CapTeam), 0.75f, true, false);
	}
	if (G->bOvertime) Bar(Cx - Bw * 0.5f, By + 62.f * S, Bw, 6.f * S, G->Fuse / Arena::OvertimeFuse, Coral, Ink);
	// presence pips
	const int32 Mine = MyTeam == 0 ? G->N0 : G->N1, Theirs = MyTeam == 0 ? G->N1 : G->N0;
	for (int32 i = 0; i < Mine; i++) Box(Cx - Bw * 0.5f - 22.f * S - i * 16.f * S, By + 22.f * S, 12.f * S, 12.f * S, TeamLin(MyTeam));
	for (int32 i = 0; i < Theirs; i++) Box(Cx + Bw * 0.5f + 10.f * S + i * 16.f * S, By + 22.f * S, 12.f * S, 12.f * S, TeamLin(1 - MyTeam));
}

// ---------------------------------------------------------------------------- self
void AArenaHUD::DrawSelf(const AArenaCharacter* C)
{
	const FOpDef& O = C->Def();
	const float X = 40.f * S, Y = H - 110.f * S, Bw = 360.f * S;
	Text(O.Name, X, Y - 34.f * S, TeamLin(C->Team), 1.1f, false);
	const float Hf = C->Health / O.Hp;
	const FLinearColor HpC = Hf < 0.35f ? Coral : Cream;
	Bar(X, Y, Bw, 26.f * S, Hf, HpC, Ink);
	// segment ticks every 25 hp make chunks readable
	for (float Hp = 25.f; Hp < O.Hp; Hp += 25.f) Box(X + Bw * Hp / O.Hp, Y, 2.f * S, 26.f * S, FLinearColor(0, 0, 0, 0.5f));
	Text(FString::FromInt(FMath::CeilToInt(C->Health)), X + Bw + 16.f * S, Y - 6.f * S, HpC, 1.4f, false);
	if (C->ProtT > 0) Text(TEXT("SPAWN SHIELD"), X, Y + 36.f * S, Gold, 0.7f, false, false);

	// ability + ultimate, bottom right
	const float Rx = W - 40.f * S, Ry = H - 120.f * S, Sz = 84.f * S;
	const float T = GetWorld()->GetTimeSeconds();
	// ability
	{
		const float X0 = Rx - Sz * 2.f - 20.f * S;
		const bool bReady = C->AbilCd <= 0;
		Box(X0, Ry, Sz, Sz, Ink);
		if (!bReady) Box(X0, Ry + Sz * (1.f - C->AbilCd / O.AbilityCd), Sz, Sz * C->AbilCd / O.AbilityCd, FLinearColor(1, 1, 1, 0.12f));
		else Box(X0, Ry, Sz, 4.f * S, TeamLin(C->Team));
		Text(bReady ? TEXT("E") : FString::FromInt(FMath::CeilToInt(C->AbilCd)), X0 + Sz * 0.5f, Ry + Sz * 0.45f, bReady ? FLinearColor::White : A(Cream, 0.6f), 1.5f);
		Text(O.AbilityName, X0 + Sz * 0.5f, Ry + Sz + 14.f * S, Cream, 0.7f, true, false);
		if (C->RecT > 0) Text(FString::Printf(TEXT("RECORDING %.1f  (E to finish)"), C->RecT), W * 0.5f, H * 0.64f, FLinearColor(0.3f, 0.9f, 1.f), 0.9f);
		if (C->IsPreviewing()) Text(TEXT("RELEASE E TO PLACE  -  WHEEL ROTATES  -  RMB CANCELS"), W * 0.5f, H * 0.64f, Gold, 0.8f, true, false);
	}
	// ultimate
	{
		const float X0 = Rx - Sz;
		const bool bReady = C->Ult >= 100.f;
		const float Pulse = bReady ? 0.5f + 0.5f * FMath::Sin(T * 8.f) : 0.f;
		Box(X0, Ry, Sz, Sz, Ink);
		Box(X0, Ry + Sz * (1.f - C->Ult / 100.f), Sz, Sz * C->Ult / 100.f, A(bReady ? Gold : TeamLin(C->Team), bReady ? 0.55f + 0.4f * Pulse : 0.35f));
		Text(bReady ? TEXT("Q") : FString::Printf(TEXT("%d%%"), FMath::FloorToInt(C->Ult)), X0 + Sz * 0.5f, Ry + Sz * 0.45f, FLinearColor::White, bReady ? 1.6f + 0.2f * Pulse : 1.f);
		Text(O.UltName, X0 + Sz * 0.5f, Ry + Sz + 14.f * S, bReady ? Gold : Cream, 0.7f, true, false);
		if (bReady) Text(TEXT("ULTIMATE READY"), X0 + Sz * 0.5f, Ry - 18.f * S, A(Gold, 0.6f + 0.4f * Pulse), 0.65f, true, false);
	}
	if (C->CastT > 0) Text(C->Op == EArenaOp::Riptide ? TEXT("BREAKER!") : TEXT("MULTIBALL!"), W * 0.5f, H * 0.36f, Gold, 2.2f);
}

// ---------------------------------------------------------------------------- crosshair
void AArenaHUD::DrawCrosshair(const AArenaCharacter* C, const AArenaFx* Fx)
{
	if (!C->bAlive) return;
	const float Cx = W * 0.5f, Cy = H * 0.5f;
	const FLinearColor Cc = A(FLinearColor::White, 0.9f);
	const float G0 = 6.f * S, L = 9.f * S;
	DrawLine(Cx - G0 - L, Cy, Cx - G0, Cy, Cc, 2.f * S); DrawLine(Cx + G0, Cy, Cx + G0 + L, Cy, Cc, 2.f * S);
	DrawLine(Cx, Cy - G0 - L, Cx, Cy - G0, Cc, 2.f * S); DrawLine(Cx, Cy + G0, Cx, Cy + G0 + L, Cc, 2.f * S);
	Box(Cx - 1.5f * S, Cy - 1.5f * S, 3.f * S, 3.f * S, Cc);
	if (!Fx || Fx->HitmarkerT > 0.32f) return;
	// hitmarker: X that pops then shrinks; gold on crits, big red on kills
	const float K = 1.f - Fx->HitmarkerT / 0.32f;
	const bool bKill = Fx->HitmarkerKill > 0;
	const FLinearColor Hc = bKill ? Coral : Fx->bHitmarkerCrit ? Gold : FLinearColor::White;
	const float In = (bKill ? 13.f : 8.f) * S * (1.f + 0.5f * K), Out = In + (bKill ? 16.f : 10.f) * S * (0.6f + 0.6f * K);
	const float Th = (bKill ? 4.f : 2.5f) * S;
	for (int32 i = 0; i < 4; i++)
	{
		const float Ang = PI * 0.25f + i * PI * 0.5f;
		const float Dx = FMath::Cos(Ang), Dy = FMath::Sin(Ang);
		DrawLine(Cx + Dx * In, Cy + Dy * In, Cx + Dx * Out, Cy + Dy * Out, A(Hc, FMath::Min(1.f, K * 1.6f)), Th);
	}
	if (Fx->Combo > 1) Text(FString::Printf(TEXT("x%d"), Fx->Combo), Cx + 34.f * S, Cy + 26.f * S, A(Gold, K), 0.8f, false);
}

// ---------------------------------------------------------------------------- world-space text
void AArenaHUD::DrawWorldText(const AArenaCharacter* Me, const AArenaFx* Fx)
{
	APlayerCameraManager* Cam = PlayerOwner ? PlayerOwner->PlayerCameraManager : nullptr;
	if (!Cam) return;
	const FVector CamLoc = Cam->GetCameraLocation(), CamFwd = Cam->GetCameraRotation().Vector();
	auto ToScreen = [&](const FVector& P, FVector2D& Out) -> bool
	{
		if (FVector::DotProduct(P - CamLoc, CamFwd) < 10.f) return false;
		const FVector Sp = Canvas->Project(P);
		Out = FVector2D(Sp.X, Sp.Y);
		return true;
	};
	const int32 MyTeam = Me ? Me->Team : 0;
	// nameplates: teammates always, enemies when close and in view
	for (TActorIterator<AArenaCharacter> It(GetWorld()); It; ++It)
	{
		const AArenaCharacter* C = *It;
		if (C == Me || !C->bAlive) continue;
		const float Dist = FVector::Dist(C->GetActorLocation(), CamLoc);
		const bool bAlly = C->Team == MyTeam;
		if (!bAlly && Dist > 2600.f) continue;
		FVector2D P;
		if (!ToScreen(C->GetActorLocation() + FVector(0, 0, 125.f), P)) continue;
		const float K = FMath::Clamp(1.4f - Dist / 3000.f, 0.55f, 1.f);
		const FString Name = C->GetPlayerState() ? C->GetPlayerState()->GetPlayerName() : TEXT("");
		Text(Name, P.X, P.Y - 16.f * S * K, A(TeamLin(C->Team), 0.95f), 0.7f * K, true, false);
		const float Bw = 70.f * S * K;
		Bar(P.X - Bw * 0.5f, P.Y - 4.f * S, Bw, 6.f * S * K, C->Health / C->Def().Hp, bAlly ? TeamLin(C->Team) : Coral, Ink);
		if (C->CastT > 0) Text(TEXT("!"), P.X, P.Y - 44.f * S, Gold, 1.6f);
	}
	if (!Fx) return;
	// damage numbers: pop in big, drift and fall, crits bigger and gold
	for (const FDamageNumber& N : Fx->Numbers)
	{
		FVector2D P;
		if (!ToScreen(N.Pos, P)) continue;
		const float Fade = N.Age > 0.6f ? 1.f - (N.Age - 0.6f) / 0.35f : 1.f;
		const float Sc = (N.bCrit ? 1.5f : 1.05f) * Pop(N.Age, 0.1f);
		Text(N.bCrit ? FString::Printf(TEXT("%d!"), N.Amount) : FString::FromInt(N.Amount), P.X, P.Y, A(N.bCrit ? Gold : FLinearColor::White, Fade), Sc);
	}
}

// ---------------------------------------------------------------------------- feed
void AArenaHUD::DrawFeed(const AArenaFx* Fx)
{
	float Y = 90.f * S;
	for (const FFeedLine& L : Fx->Feed)
	{
		const float Al = L.Age > 5.f ? 1.f - (L.Age - 5.f) : 1.f;
		const FString How = L.How == TEXT("wave") ? TEXT(" ~BREAKER~ ") : L.How == TEXT("pinball") ? TEXT(" (o) ") : L.How == TEXT("fell") ? TEXT(" fell ") : TEXT(" > ");
		const FString Line = L.Killer + How + L.Victim;
		float TW = 0, TH = 0; GetTextSize(Line, TW, TH, Small(), 0.8f * S);
		const float X = W - 30.f * S - TW;
		Box(X - 10.f * S, Y - 4.f * S, TW + 20.f * S, TH + 8.f * S, A(L.bMine ? FLinearColor(1.f, 0.8f, 0.2f, 0.35f) : Ink, Al));
		float KW = 0, KH = 0; GetTextSize(L.Killer, KW, KH, Small(), 0.8f * S);
		float HW = 0, HH = 0; GetTextSize(How, HW, HH, Small(), 0.8f * S);
		DrawText(L.Killer, A(TeamLin(L.KTeam), Al), X, Y, Small(), 0.8f * S);
		DrawText(How, A(Cream, Al), X + KW, Y, Small(), 0.8f * S);
		DrawText(L.Victim, A(TeamLin(L.VTeam), Al), X + KW + HW, Y, Small(), 0.8f * S);
		Y += TH + 12.f * S;
	}
}

// ---------------------------------------------------------------------------- banners, stamps, phases
void AArenaHUD::DrawBanners(const AArenaGameState* G, const AArenaCharacter* C, const AArenaFx* Fx, int32 MyTeam)
{
	if (Fx && Fx->BannerT < Fx->BannerLife)
	{
		const float Al = FMath::Min(1.f, (Fx->BannerLife - Fx->BannerT) * 3.f);
		const float Sc = Pop(Fx->BannerT, 0.15f);
		Text(Fx->Banner, W * 0.5f, H * 0.24f, A(Fx->BannerColor, Al), 2.6f * Sc);
		if (!Fx->BannerSub.IsEmpty()) Text(Fx->BannerSub, W * 0.5f, H * 0.24f + 52.f * S, A(Cream, Al), 1.f, true, false);
	}
	if (Fx && Fx->StampT < 1.6f)
	{
		// slams in oversized then settles; slight tilt via offset shadow
		const float Al = Fx->StampT > 1.2f ? 1.f - (Fx->StampT - 1.2f) / 0.4f : 1.f;
		const float Sc = Fx->StampT < 0.1f ? 2.4f - Fx->StampT * 10.f : 1.4f;
		Text(Fx->Stamp, W * 0.5f, H * 0.42f, A(Fx->StampColor, Al), Sc);
	}
	const float Cy = H * 0.5f;
	switch (G->Phase)
	{
	case EArenaPhase::Warmup:
		Text(TEXT("WARMUP  -  free play"), W * 0.5f, H - 190.f * S, Gold, 1.f);
		Text(TEXT("Host: ENTER starts the match (bots fill empty slots)   -   1 / 2 operator   -   T swap team   -   ESC or M menu"), W * 0.5f, H - 150.f * S, Cream, 0.8f, true, false);
		break;
	case EArenaPhase::Countdown:
	{
		const float T = G->PhaseT;
		const float Frac = T - FMath::FloorToFloat(T);
		Text(FString::FromInt(FMath::CeilToInt(T)), W * 0.5f, Cy - 120.f * S, Gold, 4.f * (1.f + 0.5f * Frac));
		Text(TEXT("GET READY"), W * 0.5f, Cy - 40.f * S, Cream, 1.2f);
		break;
	}
	case EArenaPhase::Ended:
	{
		const bool bWon = G->Winner == MyTeam;
		Text(G->Winner < 0 ? TEXT("DRAW") : bWon ? TEXT("VICTORY") : TEXT("DEFEAT"), W * 0.5f, 150.f * S, G->Winner < 0 ? Cream : bWon ? Gold : Coral, 3.6f);
		Text(TEXT("Host: R rematch   -   Y swap sides + rematch   -   L back to warmup"), W * 0.5f, H - 60.f * S, Cream, 0.85f, true, false);
		break;
	}
	default: break;
	}
	if (C && !C->bAlive && G->Phase != EArenaPhase::Ended)
	{
		Text(TEXT("WASHED OUT"), W * 0.5f, Cy + 70.f * S, Coral, 1.6f);
		Text(FString::Printf(TEXT("back in %.1f"), FMath::Max(0.f, C->RespawnT)), W * 0.5f, Cy + 115.f * S, Cream, 1.f, true, false);
	}
}

// ---------------------------------------------------------------------------- full-screen feedback
void AArenaHUD::DrawScreenFx(const AArenaCharacter* C, const AArenaFx* Fx)
{
	if (Fx->ScreenFlashT < 0.35f)
	{
		const float Al = (1.f - Fx->ScreenFlashT / 0.35f) * Fx->ScreenFlash.A;
		Box(0, 0, W, H, FLinearColor(Fx->ScreenFlash.R, Fx->ScreenFlash.G, Fx->ScreenFlash.B, Al));
	}
	// low health: pulsing red edges
	if (C && C->bAlive && C->Health / C->Def().Hp < 0.35f)
	{
		const float P = 0.5f + 0.5f * FMath::Sin(GetWorld()->GetTimeSeconds() * 6.f);
		const float Al = (0.18f + 0.14f * P) * (1.f - C->Health / C->Def().Hp / 0.35f + 0.4f);
		const FLinearColor R(0.85f, 0.05f, 0.05f, FMath::Clamp(Al, 0.f, 0.45f));
		for (int32 i = 0; i < 6; i++)
		{
			const float E = (14.f + i * 14.f) * S; const FLinearColor Ri = A(R, 1.f - i / 6.f);
			Box(0, 0, W, E, A(Ri, 0.4f)); Box(0, H - E, W, E, A(Ri, 0.4f)); Box(0, 0, E, H, A(Ri, 0.4f)); Box(W - E, 0, E, H, A(Ri, 0.4f));
		}
	}
	// hurt direction: an arc of chevrons around the crosshair pointing at the attacker
	if (Fx->HurtT < 1.f && C)
	{
		const float Al = (1.f - Fx->HurtT) * FMath::Clamp(Fx->HurtAmt / 40.f, 0.4f, 1.f);
		const float Rel = FMath::DegreesToRadians(Fx->HurtAngle); // already relative to where we looked when hit
		const float Cx = W * 0.5f, Cy = H * 0.5f, R = 150.f * S;
		for (int32 i = -3; i <= 3; i++)
		{
			const float Aa = Rel + i * 0.07f - PI * 0.5f;
			const float Ab = Rel + (i + 1) * 0.07f - PI * 0.5f;
			DrawLine(Cx + FMath::Cos(Aa) * R, Cy + FMath::Sin(Aa) * R, Cx + FMath::Cos(Ab) * R, Cy + FMath::Sin(Ab) * R, FLinearColor(1.f, 0.15f, 0.1f, Al), 7.f * S);
		}
	}
}

// ---------------------------------------------------------------------------- scoreboard
void AArenaHUD::DrawBoard(const AArenaGameState* G, int32 MyTeam)
{
	const float Bw = 900.f * S, X = (W - Bw) * 0.5f;
	float Y = G->Phase == EArenaPhase::Ended ? 240.f * S : 160.f * S;
	const float Cols[] = { 0.f, 330.f, 410.f, 490.f, 590.f, 680.f, 780.f };
	const TCHAR* Heads[] = { TEXT("PLAYER"), TEXT("K"), TEXT("D"), TEXT("DMG"), TEXT("CRITS"), TEXT("ACC"), TEXT("OBJ") };
	Box(X - 20.f * S, Y - 16.f * S, Bw + 40.f * S, 34.f * S, Ink);
	for (int32 i = 0; i < 7; i++) Text(Heads[i], X + Cols[i] * S, Y - 10.f * S, Gold, 0.75f, false, false, false);
	Y += 30.f * S;
	for (int32 Pass = 0; Pass < 2; Pass++)
	{
		const int32 T = Pass == 0 ? MyTeam : 1 - MyTeam;
		TArray<const AArenaPlayerState*> Rows;
		for (APlayerState* P : G->PlayerArray) if (const AArenaPlayerState* A2 = Cast<AArenaPlayerState>(P)) if (A2->Team == T) Rows.Add(A2);
		Rows.Sort([](const AArenaPlayerState& L, const AArenaPlayerState& R) { return L.Kills * 100 + L.Damage / 10 > R.Kills * 100 + R.Damage / 10; });
		for (const AArenaPlayerState* P : Rows)
		{
			const bool bMe = PlayerOwner && P == PlayerOwner->PlayerState.Get();
			Box(X - 20.f * S, Y - 4.f * S, Bw + 40.f * S, 34.f * S, A(TeamLin(T), bMe ? 0.45f : 0.22f));
			const FString Acc = P->Shots > 0 ? FString::Printf(TEXT("%d%%"), FMath::RoundToInt(100.f * P->Hits / P->Shots)) : TEXT("-");
			const FString Vals[] = {
				FString::Printf(TEXT("%s%s  %s  %dms"), *P->GetPlayerName(), P->bHost ? TEXT(" (host)") : TEXT(""), Arena::Op(P->Op).Name, P->bArenaBot ? 0 : FMath::RoundToInt(P->GetPingInMilliseconds())),
				FString::FromInt(P->Kills), FString::FromInt(P->Deaths), FString::FromInt(P->Damage), FString::FromInt(P->Crits), Acc, Clock(P->CapTime) };
			for (int32 i = 0; i < 7; i++) Text(Vals[i], X + Cols[i] * S, Y, FLinearColor::White, 0.8f, false, false);
			Y += 38.f * S;
		}
		Y += 18.f * S;
	}
}
