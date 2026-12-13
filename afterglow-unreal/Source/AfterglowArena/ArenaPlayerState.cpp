#include "ArenaPlayerState.h"
#include "Net/UnrealNetwork.h"

void AArenaPlayerState::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& Out) const
{
	Super::GetLifetimeReplicatedProps(Out);
	DOREPLIFETIME(AArenaPlayerState, Team);
	DOREPLIFETIME(AArenaPlayerState, Op);
	DOREPLIFETIME(AArenaPlayerState, Kills);
	DOREPLIFETIME(AArenaPlayerState, Deaths);
	DOREPLIFETIME(AArenaPlayerState, Damage);
	DOREPLIFETIME(AArenaPlayerState, Crits);
	DOREPLIFETIME(AArenaPlayerState, CapTime);
	DOREPLIFETIME(AArenaPlayerState, bArenaBot);
	DOREPLIFETIME(AArenaPlayerState, bHost);
	DOREPLIFETIME(AArenaPlayerState, Shots);
	DOREPLIFETIME(AArenaPlayerState, Hits);
}
