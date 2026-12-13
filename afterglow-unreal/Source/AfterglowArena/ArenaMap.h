// THE LAST LIDO: the single source of truth for the arena layout.
// Authored in "arena space" (metres; +x east, +y up, +z south) exactly as in the tested web build,
// converted to Unreal space (cm; +X north, +Y east, +Z up) for geometry, spawns, nav and capture.
#pragma once
#include "CoreMinimal.h"

struct FArenaSolid
{
	FName Kind;
	float X0, X1, Y0, Y1, Z0, Z1;     // arena space, metres
	bool bSlope = false; bool bSlopeX = false; float SlopeA = 0, SlopeB = 0; // top height at low/high end of axis
	int32 Gate = -1;                  // only this team (and its shots) may pass
	bool bNoCam = false;              // camera ignores it
	bool bRail = false;               // blocks movement, lets shots through
	int32 N = 0;                      // index within kind
};

struct FArenaNavLink { int32 To; float Cost; bool bDrop; };
struct FArenaNavNode { FString Name; FVector Pos; TArray<FArenaNavLink> Links; TArray<FName> Tags; bool Has(FName T) const { return Tags.Contains(T); } };
struct FArenaSpawn { FVector Pos; float Yaw; };

namespace ArenaMap
{
	const TArray<FArenaSolid>& Solids();

	/** arena metres -> Unreal centimetres */
	inline FVector ToUE(float X, float Y, float Z) { return FVector(-Z * 100.f, X * 100.f, Y * 100.f); }
	/** arena yaw (forward = -sin,-cos in x/z) -> Unreal yaw in degrees */
	inline float YawToUE(float A) { return FMath::RadiansToDegrees(-A); }

	/** Highest walkable top at (x,z) not above MaxY. Arena space. */
	float GroundAt(float X, float Z, float MaxY, int32 Team = -1);
	float TopAt(const FArenaSolid& S, float X, float Z);

	const FArenaSpawn& Spawn(int32 Team, int32 Index);

	// capture point (Unreal space)
	const FVector CapturePos = FVector(-50.f, 0.f, 0.f);
	constexpr float CaptureR = 600.f, CaptureZMax = 160.f;
	bool InCapture(const FVector& Feet);

	// bot routes
	const TArray<FArenaNavNode>& Nav();
	int32 NavId(const FString& Name);
	int32 Nearest(const FVector& P, TFunctionRef<bool(const FArenaNavNode&)> Filter);
	TArray<int32> FindPath(int32 From, int32 To, TFunctionRef<float(const FArenaNavNode&)> Bias);

	// headline numbers the builder and bots use
	constexpr float PoolDeepY = -2.4f;
	constexpr float BalconyY = 3.4f;
}
