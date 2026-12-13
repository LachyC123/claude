#include "ArenaSettings.h"
#include "ArenaAudio.h"
#include "Misc/ConfigCacheIni.h"
#include "GameFramework/GameUserSettings.h"
#include "Engine/Engine.h"

static const TCHAR* Sec = TEXT("AfterglowArena");

FArenaSettings& FArenaSettings::Get()
{
	static FArenaSettings S; static bool bLoaded = false;
	if (!bLoaded && GConfig)
	{
		bLoaded = true;
		GConfig->GetFloat(Sec, TEXT("Sens"), S.Sens, GGameUserSettingsIni);
		GConfig->GetFloat(Sec, TEXT("Volume"), S.Volume, GGameUserSettingsIni);
		GConfig->GetFloat(Sec, TEXT("Shake"), S.Shake, GGameUserSettingsIni);
		GConfig->GetInt(Sec, TEXT("Quality"), S.Quality, GGameUserSettingsIni);
		GConfig->GetString(Sec, TEXT("Name"), S.Name, GGameUserSettingsIni);
		GConfig->GetInt(Sec, TEXT("Op"), S.Op, GGameUserSettingsIni);
		S.Apply();
	}
	return S;
}

void FArenaSettings::Save() const
{
	if (!GConfig) return;
	GConfig->SetFloat(Sec, TEXT("Sens"), Sens, GGameUserSettingsIni);
	GConfig->SetFloat(Sec, TEXT("Volume"), Volume, GGameUserSettingsIni);
	GConfig->SetFloat(Sec, TEXT("Shake"), Shake, GGameUserSettingsIni);
	GConfig->SetInt(Sec, TEXT("Quality"), Quality, GGameUserSettingsIni);
	GConfig->SetString(Sec, TEXT("Name"), *Name, GGameUserSettingsIni);
	GConfig->SetInt(Sec, TEXT("Op"), Op, GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
	Apply();
}

void FArenaSettings::Apply() const
{
	ArenaAudio::MasterVolume = Volume;
	if (GEngine)
		if (UGameUserSettings* U = GEngine->GetGameUserSettings())
		{
			U->SetOverallScalabilityLevel(Quality == 0 ? 0 : Quality == 1 ? 2 : 3);
			U->ApplySettings(false);
		}
}
