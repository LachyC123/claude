// Local, pooled, arcade-style feedback: particles, light flashes, shot visuals, and everything the HUD
// needs to make hits feel loud (damage numbers, hitmarkers, streak callouts, screen punches).
// Never replicated: each machine turns the server's events into its own spectacle.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ArenaGameState.h"
#include "ArenaFx.generated.h"

class UStaticMeshComponent; class UPointLightComponent; class UMaterialInstanceDynamic; class UMaterialInterface; class AArenaCharacter;

enum class EFxShape : uint8 { Sphere, Cube, Star, Disc, Ring, Coin };

struct FFxParticle
{
	TObjectPtr<UStaticMeshComponent> C; TObjectPtr<UMaterialInstanceDynamic> M;
	FVector P, V, Spin; float Size = 0, Life = 0, Age = 0, Grav = 0, Drag = 0; EFxShape Shape = EFxShape::Sphere; bool bLive = false; bool bGrow = false;
};
struct FFxLight { TObjectPtr<UPointLightComponent> L; float Age = 0, Life = 0, Peak = 0; bool bLive = false; };
struct FFxShot
{
	int32 Id = 0; int32 Seq = 0; uint8 Kind = 0; uint8 Team = 0; bool bGhost = false; int32 Bounces = 0;
	FVector P, V; float Grav = 0, Life = 0, TrailT = 0;
	TObjectPtr<UStaticMeshComponent> Core; TObjectPtr<UStaticMeshComponent> Halo;
};

struct FDamageNumber { FVector Pos; FVector Vel; int32 Amount; bool bCrit; bool bMine; float Age; };
struct FFeedLine { FString Killer, Victim, How; int32 KTeam, VTeam; float Age; bool bMine; };

UCLASS()
class AFTERGLOWARENA_API AArenaFx : public AActor
{
	GENERATED_BODY()
public:
	AArenaFx();
	virtual void BeginPlay() override;
	virtual void Tick(float Dt) override;
	static AArenaFx* Get(const UObject* Ctx);

	/** emissive (unlit) and additive materials made by Tools/setup_assets.py; lit fallback otherwise */
	static UMaterialInstanceDynamic* GlowMat(UObject* Outer, const FLinearColor& C, float Glow);
	static UMaterialInstanceDynamic* AddMat(UObject* Outer, const FLinearColor& C, float Glow);

	// ---- primitives ----
	void Particle(const FVector& P, const FVector& V, const FLinearColor& C, float Size, float Life, float Grav = 0, float Drag = 0, EFxShape Shape = EFxShape::Sphere, bool bAdd = true);
	void Burst(const FVector& P, int32 Count, float Speed, const FLinearColor& C, float Size, float Life, float Grav = 0, EFxShape Shape = EFxShape::Sphere, float UpBias = 0.3f);
	void RingWave(const FVector& P, float Radius, const FLinearColor& C, float Life, float Thick = 10.f);
	void Flash(const FVector& P, const FLinearColor& C, float Intensity, float Radius, float Life);

	// ---- server events ----
	void OnFire(const FShotInfo& S);
	void OnShotEnd(int32 Id, const FVector& Pos, int32 VictimId, uint8 Kind, bool bCrit, bool bBounce);
	void OnDamage(int32 VictimId, int32 Amount, int32 FromId, const FVector& Pos, bool bCrit);
	void OnKill(int32 KillerId, int32 VictimId, const FString& How, const FVector& Pos, int32 Streak);
	void OnCast(int32 PlayerId, uint8 What, int32 PhaseIdx, const FVector& Pos);
	void OnBump(const FVector& Pos, int32 PlayerId, float Power);
	void OnPinHit(const FVector& Pos, int32 VictimId, bool bDamage);
	void OnSplash(const FVector& Pos, float Size, uint8 Kind);
	void OnAnnounce(uint8 What, int32 Team);

	/** the local player fired: draw the shot now, the server's MC_Fire is matched by Seq */
	void LocalShot(int32 Seq, uint8 Kind, uint8 Team, const FVector& Pos, const FVector& Vel);
	void Muzzle(const FVector& P, const FVector& Dir, uint8 Kind, uint8 Team, bool bLocal);

	// ---- HUD-facing feedback state ----
	TArray<FDamageNumber> Numbers;
	TArray<FFeedLine> Feed;
	float HitmarkerT = 9, HitmarkerKill = 0; bool bHitmarkerCrit = false;
	int32 Combo = 0; float ComboT = 0;
	FString Banner, BannerSub; FLinearColor BannerColor = FLinearColor::White; float BannerT = 9, BannerLife = 2;
	FString Stamp; float StampT = 9; FLinearColor StampColor = FLinearColor::White;   // ELIMINATED / DOUBLE SPLASH!
	FLinearColor ScreenFlash = FLinearColor::Transparent; float ScreenFlashT = 9;
	float HurtAngle = 0; float HurtT = 9; float HurtAmt = 0;
	float Trauma = 0; float FovKick = 0;

	void AddTrauma(float T) { Trauma = FMath::Min(1.f, Trauma + T); }
	void ShowBanner(const FString& Big, const FString& Small, const FLinearColor& C, float Life = 2.2f) { Banner = Big; BannerSub = Small; BannerColor = C; BannerT = 0; BannerLife = Life; }
	void ShowStamp(const FString& S, const FLinearColor& C) { Stamp = S; StampColor = C; StampT = 0; }

private:
	int32 MyId() const;
	int32 MyTeam() const;
	AArenaCharacter* Char(int32 Id) const;
	void Impact(const FVector& P, uint8 Kind, uint8 Team, bool bPlayer, bool bCrit, bool bBounce);
	FFxShot* FindShot(int32 Id);
	void KillShot(int32 Index);

	TArray<FFxParticle> Parts; int32 NextPart = 0;
	TArray<FFxLight> Lights; int32 NextLight = 0;
	TArray<FFxShot> Shots;
	TMap<int32, int32> GhostBySeq; // local seq -> ghost index id
};
