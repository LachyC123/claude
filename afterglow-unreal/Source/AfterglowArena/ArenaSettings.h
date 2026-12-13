// Player settings (mouse sensitivity, volume, camera shake, quality), saved to GameUserSettings.ini.
#pragma once
#include "CoreMinimal.h"

struct FArenaSettings
{
	float Sens = 1.f;     // multiplier
	float Volume = 0.8f;  // 0..1
	float Shake = 1.f;    // 0..1.5
	int32 Quality = 2;    // 0 low, 1 medium, 2 high
	FString Name = TEXT("Player");
	int32 Op = 0;

	static FArenaSettings& Get();
	void Save() const;
	void Apply() const;
};
