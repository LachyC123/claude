#include "ArenaAudio.h"
#include "Sound/SoundWaveProcedural.h"
#include "Sound/SoundAttenuation.h"
#include "Kismet/GameplayStatics.h"
#include "Engine/World.h"

float ArenaAudio::MasterVolume = 0.8f;

namespace
{
	constexpr int32 SR = 22050;
	using FBuf = TArray<float>;

	enum class EWave : uint8 { Sine, Square, Tri, Saw };

	float Osc(EWave W, float Ph)
	{
		const float F = Ph - FMath::FloorToFloat(Ph);
		switch (W)
		{
		case EWave::Square: return F < 0.5f ? 1.f : -1.f;
		case EWave::Tri: return 4.f * FMath::Abs(F - 0.5f) - 1.f;
		case EWave::Saw: return 2.f * F - 1.f;
		default: return FMath::Sin(F * 2.f * PI);
		}
	}
	/** add a swept tone with an exponential decay envelope and a short attack */
	void Tone(FBuf& B, float Start, float F0, float F1, float Dur, EWave W, float Vol, float Decay = 6.f, float Vib = 0.f, float VibHz = 0.f)
	{
		const int32 S0 = (int32)(Start * SR), N = (int32)(Dur * SR);
		if (B.Num() < S0 + N) B.SetNumZeroed(S0 + N);
		float Ph = 0;
		for (int32 i = 0; i < N; i++)
		{
			const float T = (float)i / SR, U = T / Dur;
			const float F = FMath::Lerp(F0, F1, U) * (1.f + Vib * FMath::Sin(2.f * PI * VibHz * T));
			Ph += F / SR;
			const float Env = FMath::Min(1.f, T * 400.f) * FMath::Exp(-Decay * U);
			B[S0 + i] += Osc(W, Ph) * Vol * Env;
		}
	}
	void Noise(FBuf& B, float Start, float Dur, float Vol, float Smooth, float Decay = 8.f)
	{
		const int32 S0 = (int32)(Start * SR), N = (int32)(Dur * SR);
		if (B.Num() < S0 + N) B.SetNumZeroed(S0 + N);
		float Lp = 0;
		for (int32 i = 0; i < N; i++)
		{
			const float U = (float)i / N;
			Lp += (FMath::FRandRange(-1.f, 1.f) - Lp) * Smooth;
			B[S0 + i] += Lp * Vol * FMath::Min(1.f, (float)i / SR * 600.f) * FMath::Exp(-Decay * U);
		}
	}

	FBuf Make(EArenaCue C)
	{
		FBuf B;
		switch (C)
		{
		case EArenaCue::SlugFire: Tone(B, 0, 900, 260, 0.13f, EWave::Sine, 0.7f, 4); Noise(B, 0, 0.08f, 0.35f, 0.2f); Tone(B, 0.02f, 1600, 600, 0.06f, EWave::Tri, 0.2f, 6); break;
		case EArenaCue::TokenFire: Tone(B, 0, 1760, 1760, 0.28f, EWave::Sine, 0.4f, 7); Tone(B, 0, 2640, 2640, 0.22f, EWave::Sine, 0.3f, 8); Noise(B, 0, 0.03f, 0.5f, 0.9f); break;
		case EArenaCue::SlugHit: Noise(B, 0, 0.15f, 0.5f, 0.15f); Tone(B, 0, 400, 120, 0.12f, EWave::Sine, 0.4f, 5); break;
		case EArenaCue::TokenHit: Tone(B, 0, 2200, 2000, 0.12f, EWave::Square, 0.15f, 8); Noise(B, 0, 0.05f, 0.4f, 0.8f); break;
		case EArenaCue::Ricochet: Tone(B, 0, 3200, 1400, 0.22f, EWave::Sine, 0.35f, 4, 0.04f, 40); break;
		case EArenaCue::Hitmarker: Tone(B, 0, 1500, 1500, 0.05f, EWave::Square, 0.25f, 5); Tone(B, 0, 3000, 3000, 0.04f, EWave::Sine, 0.2f, 6); break;
		case EArenaCue::Crit: Tone(B, 0, 2093, 2093, 0.18f, EWave::Square, 0.2f, 5); Tone(B, 0.06f, 3136, 3136, 0.25f, EWave::Sine, 0.35f, 5); Noise(B, 0, 0.03f, 0.3f, 0.9f); break;
		case EArenaCue::Kill: { const float N[4] = { 523.f, 659.f, 784.f, 1046.f }; for (int32 i = 0; i < 4; i++) Tone(B, i * 0.055f, N[i], N[i], 0.2f, EWave::Square, 0.18f, 4); Tone(B, 0.22f, 2093, 2093, 0.4f, EWave::Sine, 0.3f, 4); break; }
		case EArenaCue::Hurt: Tone(B, 0, 160, 70, 0.18f, EWave::Sine, 0.8f, 4); Noise(B, 0, 0.12f, 0.4f, 0.1f); break;
		case EArenaCue::Death: Tone(B, 0, 700, 90, 0.5f, EWave::Square, 0.2f, 3); Noise(B, 0, 0.3f, 0.4f, 0.3f, 4); break;
		case EArenaCue::Respawn: Tone(B, 0, 300, 1200, 0.35f, EWave::Tri, 0.35f, 2); break;
		case EArenaCue::Jump: Tone(B, 0, 300, 600, 0.1f, EWave::Tri, 0.25f, 4); break;
		case EArenaCue::Land: Tone(B, 0, 140, 60, 0.15f, EWave::Sine, 0.7f, 5); Noise(B, 0, 0.1f, 0.4f, 0.12f); break;
		case EArenaCue::SlipStart: Noise(B, 0, 0.5f, 0.45f, 0.08f, 3); Tone(B, 0, 200, 500, 0.5f, EWave::Sine, 0.2f, 2, 0.05f, 9); break;
		case EArenaCue::SlipRelease: Noise(B, 0, 0.6f, 0.6f, 0.12f, 3); Tone(B, 0, 600, 180, 0.4f, EWave::Sine, 0.4f, 3); break;
		case EArenaCue::BumperPlace: Tone(B, 0, 220, 220, 0.12f, EWave::Square, 0.3f, 6); Tone(B, 0.1f, 1318, 1318, 0.3f, EWave::Sine, 0.3f, 5); Tone(B, 0.16f, 1760, 1760, 0.3f, EWave::Sine, 0.3f, 5); break;
		case EArenaCue::Boing: Tone(B, 0, 180, 700, 0.55f, EWave::Sine, 0.8f, 2.5f, 0.12f, 18); Tone(B, 0, 360, 1400, 0.3f, EWave::Tri, 0.2f, 4); break;
		case EArenaCue::WaveCast: Noise(B, 0, 0.6f, 0.4f, 0.05f, 1.5f); Tone(B, 0, 80, 220, 0.6f, EWave::Saw, 0.15f, 1.5f); break;
		case EArenaCue::WaveRelease: Noise(B, 0, 1.0f, 0.8f, 0.1f, 2.5f); Tone(B, 0, 220, 60, 0.6f, EWave::Sine, 0.6f, 3); break;
		case EArenaCue::WaveCrash: Noise(B, 0, 0.9f, 0.9f, 0.25f, 3); Tone(B, 0, 120, 40, 0.4f, EWave::Sine, 0.7f, 3); break;
		case EArenaCue::PinballLaunch: for (int32 i = 0; i < 3; i++) Tone(B, i * 0.09f, 880.f * (1 + i * 0.25f), 880.f * (1 + i * 0.25f), 0.25f, EWave::Square, 0.15f, 5); Tone(B, 0, 120, 60, 0.3f, EWave::Sine, 0.5f, 4); break;
		case EArenaCue::PinballHit: Tone(B, 0, 200, 80, 0.2f, EWave::Square, 0.35f, 5); Noise(B, 0, 0.1f, 0.6f, 0.5f); break;
		case EArenaCue::Chime: Tone(B, 0, 1568, 1568, 0.7f, EWave::Sine, 0.35f, 4); Tone(B, 0, 2093, 2093, 0.6f, EWave::Sine, 0.25f, 5); Tone(B, 0, 4186, 4186, 0.3f, EWave::Sine, 0.1f, 7); break;
		case EArenaCue::Unlock: for (int32 i = 0; i < 3; i++) Tone(B, i * 0.12f, 659.f * FMath::Pow(1.26f, i), 659.f * FMath::Pow(1.26f, i), 0.3f, EWave::Tri, 0.35f, 3); break;
		case EArenaCue::CapOurs: for (int32 i = 0; i < 4; i++) Tone(B, i * 0.1f, 523.f * FMath::Pow(1.335f, i), 523.f * FMath::Pow(1.335f, i), 0.35f, EWave::Square, 0.16f, 3); break;
		case EArenaCue::CapTheirs: for (int32 i = 0; i < 3; i++) Tone(B, i * 0.14f, 440.f / FMath::Pow(1.19f, i), 440.f / FMath::Pow(1.19f, i), 0.35f, EWave::Saw, 0.15f, 3); break;
		case EArenaCue::Overtime: for (int32 i = 0; i < 6; i++) Tone(B, i * 0.12f, i & 1 ? 880.f : 660.f, i & 1 ? 880.f : 660.f, 0.1f, EWave::Square, 0.2f, 3); break;
		case EArenaCue::Count: Tone(B, 0, 880, 880, 0.15f, EWave::Square, 0.2f, 5); break;
		case EArenaCue::Go: Tone(B, 0, 1760, 1760, 0.4f, EWave::Square, 0.2f, 3); Tone(B, 0, 880, 880, 0.4f, EWave::Square, 0.2f, 3); break;
		case EArenaCue::Win: for (int32 i = 0; i < 6; i++) Tone(B, i * 0.12f, 523.f * FMath::Pow(2.f, i / 4.f), 523.f * FMath::Pow(2.f, i / 4.f), 0.4f, EWave::Square, 0.16f, 3); break;
		case EArenaCue::Lose: for (int32 i = 0; i < 4; i++) Tone(B, i * 0.18f, 392.f / FMath::Pow(1.12f, i), 392.f / FMath::Pow(1.12f, i), 0.5f, EWave::Tri, 0.3f, 3); break;
		case EArenaCue::UltReady: Tone(B, 0, 523, 1046, 0.3f, EWave::Square, 0.18f, 2); Tone(B, 0.2f, 1568, 1568, 0.5f, EWave::Sine, 0.3f, 3); break;
		}
		// soft clip
		for (float& S : B) S = FMath::Clamp(S * 0.9f, -1.f, 1.f);
		return B;
	}

	TMap<uint8, TArray<uint8>> GPcm;
	USoundAttenuation* Att()
	{
		static TWeakObjectPtr<USoundAttenuation> A;
		if (!A.IsValid())
		{
			USoundAttenuation* N = NewObject<USoundAttenuation>(GetTransientPackage());
			N->AddToRoot();
			N->Attenuation.bAttenuate = true;
			N->Attenuation.bSpatialize = true;
			N->Attenuation.AttenuationShape = EAttenuationShape::Sphere;
			N->Attenuation.AttenuationShapeExtents = FVector(400.f, 0, 0);
			N->Attenuation.FalloffDistance = 4500.f;
			A = N;
		}
		return A.Get();
	}
}

void ArenaAudio::Play(const UObject* Ctx, EArenaCue Cue, const FVector& Pos, float Pitch, float Volume)
{
	UWorld* W = Ctx ? Ctx->GetWorld() : nullptr;
	if (!W || W->GetNetMode() == NM_DedicatedServer || MasterVolume <= 0.f) return;
	TArray<uint8>* Pcm = GPcm.Find((uint8)Cue);
	if (!Pcm)
	{
		const FBuf B = Make(Cue);
		TArray<uint8> Bytes; Bytes.SetNumUninitialized(B.Num() * 2);
		int16* D = (int16*)Bytes.GetData();
		for (int32 i = 0; i < B.Num(); i++) D[i] = (int16)(B[i] * 30000.f);
		Pcm = &GPcm.Add((uint8)Cue, MoveTemp(Bytes));
	}
	USoundWaveProcedural* Wave = NewObject<USoundWaveProcedural>(GetTransientPackage());
	Wave->SetSampleRate(SR);
	Wave->NumChannels = 1;
	Wave->Duration = Pcm->Num() / 2.f / SR;
	Wave->SoundGroup = SOUNDGROUP_Default;
	Wave->bLooping = false;
	Wave->QueueAudio(Pcm->GetData(), Pcm->Num());
	const float V = Volume * MasterVolume;
	if (Pos.IsZero()) UGameplayStatics::PlaySound2D(W, Wave, V, Pitch);
	else UGameplayStatics::PlaySoundAtLocation(W, Wave, Pos, V, Pitch, 0.f, Att());
}
