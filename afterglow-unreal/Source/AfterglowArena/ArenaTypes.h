// Shared tuning for Afterglow Arena. All distances are centimetres, speeds cm/s, times seconds.
// Numbers are ported 1:1 from the tested web build (metres x100).
#pragma once
#include "CoreMinimal.h"
#include "ArenaTypes.generated.h"

UENUM(BlueprintType)
enum class EArenaOp : uint8 { Riptide, Clank };

UENUM(BlueprintType)
enum class EArenaPhase : uint8 { Warmup, Countdown, Playing, Ended };

/** Procedural sound cues (see ArenaAudio). */
enum class EArenaCue : uint8
{
	SlugFire, TokenFire, SlugHit, TokenHit, Ricochet, Hitmarker, Crit, Kill, Hurt, Death, Respawn,
	Jump, Land, SlipStart, SlipRelease, BumperPlace, Boing, WaveCast, WaveRelease, WaveCrash,
	PinballLaunch, PinballHit, Chime, Unlock, CapOurs, CapTheirs, Overtime, Count, Go, Win, Lose, UltReady
};

struct FOpDef
{
	const TCHAR* Name; const TCHAR* Role;
	float Hp, Speed;
	float FireInterval, ProjSpeed, ProjDmg, ProjGravity, ProjRadius, ProjLife; int32 Ricochet;
	const TCHAR* AbilityName; float AbilityCd; const TCHAR* UltName;
};

namespace Arena
{
	inline const FOpDef& Op(EArenaOp Id)
	{
		static const FOpDef Riptide{ TEXT("RIPTIDE"), TEXT("Rescue skater"), 220.f, 660.f, 0.30f, 4600.f, 24.f, 200.f, 34.f, 1.6f, 0, TEXT("Slipstream"), 11.f, TEXT("Breaker") };
		static const FOpDef Clank{ TEXT("CLANK"), TEXT("Change-machine repair bot"), 260.f, 590.f, 0.46f, 3800.f, 34.f, 700.f, 30.f, 2.2f, 1, TEXT("Bumper"), 9.f, TEXT("Multiball") };
		return Id == EArenaOp::Riptide ? Riptide : Clank;
	}

	// body
	constexpr float PlayerR = 45.f, PlayerH = 180.f, HalfH = 90.f, StepH = 50.f, Gravity = 2400.f, JumpV = 770.f;
	// competitive: shots that pass through the top of the body are crits
	constexpr float CritHeight = 142.f;   // above the feet
	constexpr float CritMul = 1.5f;
	constexpr float MaxRewind = 0.20f;    // lag compensation cap (seconds)

	// Slipstream
	constexpr float StreamRecMax = 2.6f, StreamRecSpeedMul = 1.35f, StreamSample = 50.f, StreamMinLen = 300.f, StreamLife = 10.f, StreamSpeed = 1450.f, StreamHalfW = 130.f;
	// Bumper
	constexpr float BumperR = 95.f, BumperLife = 22.f, BumperRange = 900.f, BumperBaseH = 750.f, BumperBaseV = 1050.f, BumperInH = 0.38f, BumperInV = 0.55f, BumperInFloor = 700.f, BumperInCap = 1000.f, BumperCd = 0.7f;
	// Breaker wave
	constexpr float WaveCast = 0.55f, WaveSpeed = 1600.f, WaveLife = 1.7f, WaveHalfW = 400.f, WaveDepth = 180.f, WaveDmg = 45.f, WavePop = 650.f;
	// Multiball
	constexpr float PinCast = 0.5f, PinR = 85.f, PinSpeed = 1500.f, PinLife = 7.f, PinDmg = 42.f, PinKnock = 900.f, PinRehit = 0.8f, PinSpread = 0.3f; constexpr int32 PinHitCap = 3;

	// match
	constexpr float RespawnTime = 5.f, RegenDelay = 5.f, RegenRate = 28.f, SpawnProt = 2.f;
	constexpr int32 ScoreToWin = 100;
	constexpr float ScorePeriod = 1.25f, CaptureTime = 4.5f, MatchTime = 360.f, PointUnlock = 8.f, Countdown = 4.f, OvertimeFuse = 3.f;

	static const FLinearColor TeamColor[2] = { FLinearColor(0.07f, 0.40f, 1.0f), FLinearColor(1.0f, 0.11f, 0.06f) };
	static const TCHAR* TeamName[2] = { TEXT("BLUE"), TEXT("RED") };
	inline FColor TeamFColor(int32 T) { return T == 0 ? FColor(74, 168, 255) : T == 1 ? FColor(255, 91, 74) : FColor(230, 225, 205); }
}
