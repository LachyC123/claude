// Procedurally synthesised arcade sound cues (no audio assets needed). Each operator has its own voice:
// Riptide's slug is a watery bloop, Clank's token a coin "ching".
#pragma once
#include "CoreMinimal.h"
#include "ArenaTypes.h"

namespace ArenaAudio
{
	/** Pos == ZeroVector plays as a 2D (UI) sound. */
	void Play(const UObject* Ctx, EArenaCue Cue, const FVector& Pos = FVector::ZeroVector, float Pitch = 1.f, float Volume = 1.f);
	extern float MasterVolume;
}
