// The operator pawn. Movement is Unreal's predicted CharacterMovement, extended so currents, waves and
// bumpers are part of the predicted step. Combat is server-authoritative (ArenaGameMode); the owning
// client draws its own shot instantly and the server confirms it.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "ArenaTypes.h"
#include "ArenaCharacter.generated.h"

class USpringArmComponent; class UCameraComponent; class UStaticMeshComponent; class UMaterialInstanceDynamic; class UAnimSequence;

UCLASS()
class AFTERGLOWARENA_API UArenaMovement : public UCharacterMovementComponent
{
	GENERATED_BODY()
public:
	UArenaMovement();
	virtual void CalcVelocity(float DeltaTime, float Friction, bool bFluid, float BrakingDeceleration) override;
	virtual void UpdateCharacterStateBeforeMovement(float DeltaSeconds) override;
	virtual float GetMaxSpeed() const override;
	virtual float GetMaxAcceleration() const override;

	bool bRiding = false;   // on a Slipstream current
	bool bSurfing = false;  // carried by an allied wave
	float BumpCd = 0;
};

USTRUCT()
struct FPosSample { GENERATED_BODY() float T = 0; FVector P = FVector::ZeroVector; };

UCLASS()
class AFTERGLOWARENA_API AArenaCharacter : public ACharacter
{
	GENERATED_BODY()
public:
	AArenaCharacter(const FObjectInitializer& OI);
	virtual void BeginPlay() override;
	virtual void Tick(float Dt) override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;
	virtual void Landed(const FHitResult& Hit) override;
	virtual void OnJumped_Implementation() override;
	virtual bool CanJumpInternal_Implementation() const override;

	// ---- replicated state ----
	UPROPERTY(ReplicatedUsing = OnRep_Identity) int32 Team = 0;
	UPROPERTY(ReplicatedUsing = OnRep_Identity) EArenaOp Op = EArenaOp::Riptide;
	UPROPERTY(Replicated) float Health = 220;
	UPROPERTY(ReplicatedUsing = OnRep_Alive) bool bAlive = true;
	UPROPERTY(Replicated) float Ult = 0;
	UPROPERTY(Replicated) float AbilCd = 0;
	UPROPERTY(Replicated) float RecT = 0;   // Riptide recording a current
	UPROPERTY(Replicated) float CastT = 0;  // ult wind-up
	UPROPERTY(Replicated) float ProtT = 0;  // spawn protection
	UPROPERTY(Replicated) float RespawnT = 0;

	const FOpDef& Def() const { return Arena::Op(Op); }
	int32 PlayerId() const;
	class AArenaGameState* GS() const;

	// ---- server-only state ----
	float FireCd = 0; float LastHurt = -99; TArray<FVector> RecPts; uint8 CastKind = 0;
	TArray<FPosSample> History; // lag compensation
	FVector PosAt(float ServerTime) const;
	TSet<int32> WaveHits;

	// ---- input (local) ----
	void SetFireHeld(bool b) { bFireHeld = b; }
	void PressAbility();
	void ReleaseAbility(bool bCancel);
	void PressUlt();
	void RotatePreview(float Steps) { PreviewRot += Steps * 22.5f; }
	bool IsPreviewing() const { return bPreviewing; }

	UFUNCTION(Server, Reliable) void Server_Fire(int32 Seq, float Yaw, float Pitch);
	UFUNCTION(Server, Reliable) void Server_Slip();
	UFUNCTION(Server, Reliable) void Server_Bumper(FVector_NetQuantize10 Pos, float Yaw);
	UFUNCTION(Server, Reliable) void Server_Ult();

	/** Shared shot construction: the server's truth and the owner's instant twin use the same maths. */
	static void MakeShot(const AArenaCharacter* C, float Yaw, float Pitch, FVector& OutPos, FVector& OutVel);
	FVector Feet() const { return GetActorLocation() - FVector(0, 0, Arena::HalfH); }

	// ---- feedback hooks (all machines) ----
	void HitFlash(bool bCrit, int32 Amount);
	void PlayFireAnim();
	void PlayDeath();
	void PlayRespawn();
	void PlayCastAnim(bool bUlt);
	void PlayLand(float Pow);
	void PlayLaunch();

	UFUNCTION() void OnRep_Identity();
	UFUNCTION() void OnRep_Alive();

	UPROPERTY(VisibleAnywhere) TObjectPtr<USpringArmComponent> Arm;
	UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> Cam;
	/** root of the procedural fallback body (used until Tripo meshes are imported) */
	UPROPERTY() TObjectPtr<USceneComponent> Body;

	float ArmLength() const;
private:
	void BuildVisual();
	void BuildFallback();
	void UpdateLocal(float Dt);
	void UpdateAnim(float Dt);
	void ApplyGateIgnores();
	bool bVisualBuilt = false; bool bGatesDone = false;
	EArenaOp BuiltOp = EArenaOp::Riptide; int32 BuiltTeam = -1;

	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Parts;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> LegL;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> LegR;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> ArmL;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> ArmR;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Head;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Ring;     // team ring under the feet
	UPROPERTY() TArray<TObjectPtr<UMaterialInstanceDynamic>> RimMats;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimIdle;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimRun;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimJump;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimSurf;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimHit;
	UPROPERTY() TObjectPtr<UAnimSequence> AnimWin;
	UAnimSequence* CurAnim = nullptr;
	bool bSkeletal = false;

	// local input state
	bool bFireHeld = false; float LocalFireCd = 0; int32 ShotSeq = 0;
	bool bPreviewing = false; float PreviewRot = 0; FVector PreviewPos; bool bPreviewOk = false;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> PreviewBase;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> PreviewArrow;
	TArray<TObjectPtr<UStaticMeshComponent>> PreviewArc;
	bool bUltWasReady = false;
	float LastFallZ = 0;

	// feedback animation state
	float FlashT = 9, FlashPow = 0, HitStopT = 0, SquashT = 9, SquashPow = 0, RecoilT = 9, CastAnimT = 9, LaunchT = 9, DeathT = 9, SpawnT = 9, WalkPh = 0;
	FVector HitJolt = FVector::ZeroVector;
};
