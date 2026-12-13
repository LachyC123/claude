// Ability entities. Replicated so the owning client's movement prediction sees the same currents,
// bumpers and waves the server does (riding and launching are predicted, not corrected after the fact).
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ArenaEntities.generated.h"

class UStaticMeshComponent; class UMaterialInstanceDynamic; class UPointLightComponent;

struct FStreamProbe { float Dist = 1e9f; FVector Tangent = FVector::ZeroVector; FVector ToCentre = FVector::ZeroVector; float Z = 0; };

UCLASS()
class AFTERGLOWARENA_API AStreamActor : public AActor
{
	GENERATED_BODY()
public:
	AStreamActor();
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type R) override;
	virtual void Tick(float Dt) override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(ReplicatedUsing = OnRep_Points) TArray<FVector_NetQuantize10> Points;
	UPROPERTY(Replicated) int32 Team = 0;
	UPROPERTY(Replicated) float T0 = 0;
	UPROPERTY(Replicated) float T1 = 0;

	bool Active(float Now) const { return Now >= T0 && Now <= T1; }
	/** nearest point on the current; false once a rider has passed the last point */
	bool Probe(const FVector& Feet, FStreamProbe& Out) const;

	UFUNCTION() void OnRep_Points();
private:
	void BuildVisual();
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Chevrons;
	TArray<float> Cum; float Len = 0; float Anim = 0; bool bBuilt = false;
};

UCLASS()
class AFTERGLOWARENA_API ABumperActor : public AActor
{
	GENERATED_BODY()
public:
	ABumperActor();
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type R) override;
	virtual void Tick(float Dt) override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(ReplicatedUsing = OnRep_Setup) int32 Team = 0;
	UPROPERTY(Replicated) int32 OwnerId = 0;
	UPROPERTY(ReplicatedUsing = OnRep_Setup) FVector_NetQuantizeNormal Dir = FVector(1, 0, 0);
	UPROPERTY(Replicated) float T1 = 0;

	/** visual squash-and-stretch + light flash when anyone is launched */
	void Pulse(float Power);
	UFUNCTION() void OnRep_Setup();
private:
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Base;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Cap;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Ring;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Arrow;
	UPROPERTY() TObjectPtr<UPointLightComponent> Light;
	float PulseT = 1; float PulsePow = 0; float Life = 0;
};

UCLASS()
class AFTERGLOWARENA_API AWaveActor : public AActor
{
	GENERATED_BODY()
public:
	AWaveActor();
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type R) override;
	virtual void Tick(float Dt) override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(Replicated) int32 Team = 0;
	UPROPERTY(Replicated) int32 OwnerId = 0;
	UPROPERTY(Replicated) FVector_NetQuantize10 Origin;
	UPROPERTY(Replicated) FVector_NetQuantizeNormal Dir = FVector(1, 0, 0);
	UPROPERTY(Replicated) float T0 = 0;
	UPROPERTY(Replicated) float T1 = 0;
	UPROPERTY(Replicated) float CrestZ = 0;

	FVector Front(float Now) const;
	bool Active(float Now) const { return Now >= T0 && Now <= T1; }
	/** where a body sits relative to the wave front: along / lateral (cm) */
	bool InWave(const FVector& Feet, float Now) const;

	TSet<int32> HitIds; // server: enemies already hurt
private:
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Parts;
	float Anim = 0;
};

UCLASS()
class AFTERGLOWARENA_API APinballActor : public AActor
{
	GENERATED_BODY()
public:
	APinballActor();
	virtual void Tick(float Dt) override;
	virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const override;

	UPROPERTY(Replicated) int32 Team = 0;
	int32 OwnerId = 0;
	FVector Vel = FVector::ZeroVector;
	float T1 = 0;
	TSharedPtr<TMap<int32, int32>> SharedHits; // per-cast damage cap across all three balls
	TMap<int32, float> Rehit;

	void Flash() { FlashT = 0.f; }
private:
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Ball;
	UPROPERTY() TObjectPtr<UPointLightComponent> Light;
	float FlashT = 1; float Spin = 0;
	void ServerStep(float Dt);
};
