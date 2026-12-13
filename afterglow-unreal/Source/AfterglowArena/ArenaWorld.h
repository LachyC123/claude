// Builds THE LAST LIDO at runtime on every machine from ArenaMap::Solids(): collision, blockout art,
// lighting, sea and the capture ring. Nothing is authored in a .umap, so server and clients always agree.
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ArenaWorld.generated.h"

class UStaticMeshComponent;
class UPrimitiveComponent;
class UMaterialInstanceDynamic;
class UStaticMesh;
class UMaterialInterface;

UCLASS()
class AFTERGLOWARENA_API AArenaWorld : public AActor
{
	GENERATED_BODY()
public:
	AArenaWorld();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	/** gate components that only `team` may pass */
	UPROPERTY() TArray<TObjectPtr<UPrimitiveComponent>> Gates0;
	UPROPERTY() TArray<TObjectPtr<UPrimitiveComponent>> Gates1;
	const TArray<TObjectPtr<UPrimitiveComponent>>& GatesFor(int32 Team) const { return Team == 0 ? Gates0 : Gates1; }

	static AArenaWorld* Get(const UObject* WorldContext);

	/** basic-shape helpers shared by FX, entities and fallback characters */
	static UStaticMesh* Cube();
	static UStaticMesh* Sphere();
	static UStaticMesh* Cylinder();
	static UStaticMesh* Cone();
	static UMaterialInstanceDynamic* Paint(UObject* Outer, const FLinearColor& C);

private:
	UStaticMeshComponent* Box(const FVector& Center, const FVector& SizeCm, const FRotator& Rot, const FLinearColor& Color, bool bCollide, bool bVisible);
	void BuildSolids();
	void BuildDressing();
	void BuildLighting();
	void BuildRing();

	UPROPERTY() TArray<TObjectPtr<UMaterialInstanceDynamic>> RingMats;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> RingSegs;
	int32 NextComp = 0;
	float Time = 0;
};
