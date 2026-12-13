#include "ArenaPlayerController.h"
#include "ArenaCharacter.h"
#include "ArenaGameMode.h"
#include "ArenaGameState.h"
#include "ArenaPlayerState.h"
#include "ArenaSettings.h"
#include "ArenaAudio.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "Kismet/GameplayStatics.h"
#include "Engine/GameViewportClient.h"
#include "Engine/LocalPlayer.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Framework/Application/SlateApplication.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SSpacer.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Input/SSlider.h"
#include "Styling/CoreStyle.h"

// ============================================================================ the menu
namespace
{
	const FLinearColor Ink(0.02f, 0.03f, 0.06f, 0.92f);
	const FLinearColor Cream(1.f, 0.95f, 0.82f);
	const FLinearColor Coral(1.f, 0.42f, 0.33f);
	const FLinearColor Teal(0.12f, 0.85f, 0.78f);
	const FLinearColor Gold(1.f, 0.78f, 0.22f);
	FSlateFontInfo Font(int32 Size, bool bBold = true) { return FCoreStyle::GetDefaultFontStyle(bBold ? "Bold" : "Regular", Size); }
}

class SArenaMenu : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SArenaMenu) {}
		SLATE_ARGUMENT(TWeakObjectPtr<AArenaPlayerController>, PC)
		SLATE_ARGUMENT(bool, bInMatch)
	SLATE_END_ARGS()

	TWeakObjectPtr<AArenaPlayerController> PC;
	int32 TeamSize = 3; bool bBots = true; int32 Diff = 1; FString Ip = TEXT("127.0.0.1");
	TSharedPtr<SEditableTextBox> NameBox, IpBox;

	void Construct(const FArguments& A)
	{
		PC = A._PC;
		FArenaSettings& S = FArenaSettings::Get();
		if (const UWorld* W = PC.IsValid() ? PC->GetWorld() : nullptr)
			if (const AArenaGameState* G = W->GetGameState<AArenaGameState>()) { TeamSize = G->TeamSize; bBots = G->bBots; Diff = G->Difficulty; }
		const bool bInMatch = A._bInMatch;

		ChildSlot
		[
			SNew(SOverlay)
			+ SOverlay::Slot()[ SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush("WhiteBrush")).BorderBackgroundColor(FLinearColor(0.01f, 0.02f, 0.05f, 0.55f)) ]
			+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(760)
				[
					SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush("WhiteBrush")).BorderBackgroundColor(Ink).Padding(FMargin(36, 28))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()[ SNew(STextBlock).Text(FText::FromString(TEXT("AFTERGLOW ARENA"))).Font(Font(40)).ColorAndOpacity(Coral) ]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 18)[ SNew(STextBlock).Text(FText::FromString(TEXT("THE LAST LIDO  -  3v3 capture"))).Font(Font(14, false)).ColorAndOpacity(Cream) ]

						// name
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ Label(TEXT("NAME")) ]
							+ SHorizontalBox::Slot().FillWidth(1)
							[
								SAssignNew(NameBox, SEditableTextBox).Text(FText::FromString(S.Name)).Font(Font(16, false))
								.OnTextCommitted_Lambda([](const FText& T, ETextCommit::Type) { FArenaSettings& St = FArenaSettings::Get(); St.Name = T.ToString().Left(16); St.Save(); })
							]
						]
						// operator
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 10)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ Label(TEXT("OPERATOR")) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("RIPTIDE  (1)"), [this]() { return FArenaSettings::Get().Op == 0; }, [this]() { PickOp(0); }, Teal) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("CLANK  (2)"), [this]() { return FArenaSettings::Get().Op == 1; }, [this]() { PickOp(1); }, Gold) ]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 10)
						[
							SNew(STextBlock).Font(Font(11, false)).ColorAndOpacity(FLinearColor(0.8f, 0.8f, 0.8f)).AutoWrapText(true)
							.Text_Lambda([]() { return FText::FromString(FArenaSettings::Get().Op == 0
								? TEXT("RIPTIDE - fast rescue skater. Lifeguard slugs (crit the head). E: Slipstream - skate a route, it becomes a current your team rides. Q: Breaker - a wave that carries allies and bowls enemies over.")
								: TEXT("CLANK - sturdy change-machine bot. Lobbed tokens that ricochet once. E: Bumper - place a pinball bumper that launches anyone (wheel rotates it). Q: Multiball - three chrome pinballs."));
							})
						]
						// rules
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 6)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ Label(TEXT("TEAMS")) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("1v1"), [this]() { return TeamSize == 1; }, [this]() { TeamSize = 1; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("2v2"), [this]() { return TeamSize == 2; }, [this]() { TeamSize = 2; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("3v3"), [this]() { return TeamSize == 3; }, [this]() { TeamSize = 3; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(18, 0, 4, 0)[ Choice(TEXT("BOTS ON"), [this]() { return bBots; }, [this]() { bBots = !bBots; Rules(); }, Teal) ]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 6)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ Label(TEXT("BOTS")) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("CHILL"), [this]() { return Diff == 0; }, [this]() { Diff = 0; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("NORMAL"), [this]() { return Diff == 1; }, [this]() { Diff = 1; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("SHARP"), [this]() { return Diff == 2; }, [this]() { Diff = 2; Rules(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("PRACTICE (hold fire)"), [this]() { return Diff == 3; }, [this]() { Diff = 3; Rules(); }, Cream) ]
						]
						// play
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 18, 0, 6)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)[ Big(bInMatch ? TEXT("RESUME") : TEXT("PLAY HERE"), Teal, [this]() { Close(); }) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)[ Big(TEXT("HOST FOR A FRIEND"), Coral, [this]() { Commit(); if (PC.IsValid()) PC->HostGame(TeamSize, bBots, Diff); }) ]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 6)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ Label(TEXT("JOIN IP")) ]
							+ SHorizontalBox::Slot().FillWidth(1).Padding(0, 0, 8, 0)[ SAssignNew(IpBox, SEditableTextBox).Text(FText::FromString(Ip)).Font(Font(16, false)) ]
							+ SHorizontalBox::Slot().AutoWidth()[ Big(TEXT("JOIN"), Gold, [this]() { Commit(); if (PC.IsValid() && IpBox.IsValid()) PC->JoinGame(IpBox->GetText().ToString().TrimStartAndEnd()); }) ]
						]
						// settings
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 16, 0, 2)[ Label(TEXT("SETTINGS")) ]
						+ SVerticalBox::Slot().AutoHeight()[ SliderRow(TEXT("Mouse"), 0.1f, 3.f, []() { return FArenaSettings::Get().Sens; }, [](float V) { FArenaSettings::Get().Sens = V; }) ]
						+ SVerticalBox::Slot().AutoHeight()[ SliderRow(TEXT("Volume"), 0.f, 1.f, []() { return FArenaSettings::Get().Volume; }, [](float V) { FArenaSettings::Get().Volume = V; ArenaAudio::MasterVolume = V; }) ]
						+ SVerticalBox::Slot().AutoHeight()[ SliderRow(TEXT("Screen shake"), 0.f, 1.5f, []() { return FArenaSettings::Get().Shake; }, [](float V) { FArenaSettings::Get().Shake = V; }) ]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ SNew(STextBlock).Text(FText::FromString(TEXT("Quality"))).Font(Font(12, false)).ColorAndOpacity(Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("LOW"), []() { return FArenaSettings::Get().Quality == 0; }, []() { FArenaSettings::Get().Quality = 0; FArenaSettings::Get().Save(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("MEDIUM"), []() { return FArenaSettings::Get().Quality == 1; }, []() { FArenaSettings::Get().Quality = 1; FArenaSettings::Get().Save(); }, Cream) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(4, 0)[ Choice(TEXT("HIGH"), []() { return FArenaSettings::Get().Quality == 2; }, []() { FArenaSettings::Get().Quality = 2; FArenaSettings::Get().Save(); }, Cream) ]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(0, 14, 0, 0)
						[
							SNew(STextBlock).Font(Font(11, false)).ColorAndOpacity(FLinearColor(0.75f, 0.75f, 0.75f)).AutoWrapText(true)
							.Text(FText::FromString(TEXT("WASD move  -  SPACE jump  -  LMB fire  -  E ability (hold Clank's to aim, RMB cancels)  -  Q ultimate  -  TAB scores  -  T swap team  -  ENTER start match (host)  -  R rematch  -  Y swap sides + rematch  -  L back to warmup  -  ESC menu")))
						]
						+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Right).Padding(0, 10, 0, 0)[ Big(TEXT("QUIT"), FLinearColor(0.5f, 0.5f, 0.55f), [this]() { if (PC.IsValid()) PC->ConsoleCommand(TEXT("quit")); }) ]
					]
				]
			]
		];
	}

	virtual bool SupportsKeyboardFocus() const override { return true; }
	virtual FReply OnKeyDown(const FGeometry& G, const FKeyEvent& K) override
	{
		if (K.GetKey() == EKeys::Escape) { Close(); return FReply::Handled(); }
		return FReply::Unhandled();
	}

private:
	TSharedRef<SWidget> Label(const TCHAR* T) { return SNew(STextBlock).Text(FText::FromString(T)).Font(Font(13)).ColorAndOpacity(Gold).MinDesiredWidth(90.f); }

	TSharedRef<SWidget> Choice(const TCHAR* T, TFunction<bool()> IsOn, TFunction<void()> OnClick, FLinearColor Accent)
	{
		return SNew(SButton)
			.ButtonColorAndOpacity_Lambda([IsOn, Accent]() { return IsOn() ? FSlateColor(Accent) : FSlateColor(FLinearColor(0.12f, 0.13f, 0.17f)); })
			.ContentPadding(FMargin(12, 6))
			.OnClicked_Lambda([OnClick]() { OnClick(); return FReply::Handled(); })
			[
				SNew(STextBlock).Text(FText::FromString(T)).Font(Font(12))
				.ColorAndOpacity_Lambda([IsOn]() { return IsOn() ? FSlateColor(FLinearColor(0.02f, 0.02f, 0.04f)) : FSlateColor(FLinearColor::White); })
			];
	}

	TSharedRef<SWidget> Big(const TCHAR* T, FLinearColor C, TFunction<void()> OnClick)
	{
		return SNew(SButton).ButtonColorAndOpacity(C).ContentPadding(FMargin(20, 10))
			.OnClicked_Lambda([this, OnClick]() { ArenaAudio::Play(PC.Get(), EArenaCue::Chime); OnClick(); return FReply::Handled(); })
			[ SNew(STextBlock).Text(FText::FromString(T)).Font(Font(16)).ColorAndOpacity(FLinearColor(0.02f, 0.02f, 0.04f)) ];
	}

	TSharedRef<SWidget> SliderRow(const TCHAR* T, float Min, float Max, TFunction<float()> Get, TFunction<void(float)> Set)
	{
		return SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)[ SNew(SBox).WidthOverride(120)[ SNew(STextBlock).Text(FText::FromString(T)).Font(Font(12, false)).ColorAndOpacity(Cream) ] ]
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
			[
				SNew(SSlider).MinValue(Min).MaxValue(Max).Value_Lambda([Get]() { return Get(); })
				.OnValueChanged_Lambda([Set](float V) { Set(V); })
				.OnMouseCaptureEnd_Lambda([]() { FArenaSettings::Get().Save(); })
			]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(10, 0, 0, 0)
			[ SNew(SBox).WidthOverride(50)[ SNew(STextBlock).Font(Font(12, false)).ColorAndOpacity(Cream).Text_Lambda([Get]() { return FText::AsNumber(FMath::RoundToFloat(Get() * 100.f) / 100.f); }) ] ];
	}

	void PickOp(int32 Op) { FArenaSettings& S = FArenaSettings::Get(); S.Op = Op; S.Save(); if (PC.IsValid()) PC->PickOp(Op == 0 ? EArenaOp::Riptide : EArenaOp::Clank); }
	void Rules() { if (PC.IsValid()) PC->Server_SetRules(TeamSize, bBots, Diff); }
	void Commit()
	{
		FArenaSettings& S = FArenaSettings::Get();
		if (NameBox.IsValid()) { const FString N = NameBox->GetText().ToString().TrimStartAndEnd().Left(16); if (!N.IsEmpty()) S.Name = N; }
		S.Save();
	}
	void Close() { Commit(); if (PC.IsValid()) { if (APlayerState* P = PC->PlayerState) if (P->GetPlayerName() != FArenaSettings::Get().Name) PC->ServerChangeName(FArenaSettings::Get().Name); PC->CloseMenu(); } }
};

// ============================================================================ controller
AArenaPlayerController::AArenaPlayerController()
{
	bShowMouseCursor = false;
}

static UInputAction* MakeAction(UObject* Outer, TArray<TObjectPtr<UInputAction>>& Keep, EInputActionValueType Type)
{
	UInputAction* A = NewObject<UInputAction>(Outer);
	A->ValueType = Type;
	Keep.Add(A);
	return A;
}

void AArenaPlayerController::SetupInputComponent()
{
	Super::SetupInputComponent();
	UEnhancedInputComponent* EI = Cast<UEnhancedInputComponent>(InputComponent);
	if (!EI) { UE_LOG(LogTemp, Error, TEXT("Enhanced Input is not the default input component: check Config/DefaultInput.ini")); return; }

	Ctx = NewObject<UInputMappingContext>(this);
	Actions.Reset();
	auto Key = [this](UInputAction* A, const FKey& K, bool bSwizzle = false, bool bNegate = false)
	{
		FEnhancedActionKeyMapping& M = Ctx->MapKey(A, K);
		if (bSwizzle) M.Modifiers.Add(NewObject<UInputModifierSwizzleAxis>(this));
		if (bNegate) M.Modifiers.Add(NewObject<UInputModifierNegate>(this));
	};
	auto Button = [&](const FKey& K, void (AArenaPlayerController::*Down)(), void (AArenaPlayerController::*Up)() = nullptr)
	{
		UInputAction* A = MakeAction(this, Actions, EInputActionValueType::Boolean);
		Key(A, K);
		EI->BindAction(A, ETriggerEvent::Started, this, Down);
		if (Up) EI->BindAction(A, ETriggerEvent::Completed, this, Up);
	};

	UInputAction* MoveA = MakeAction(this, Actions, EInputActionValueType::Axis2D);
	Key(MoveA, EKeys::W, true); Key(MoveA, EKeys::S, true, true); Key(MoveA, EKeys::D); Key(MoveA, EKeys::A, false, true);
	EI->BindAction(MoveA, ETriggerEvent::Triggered, this, &AArenaPlayerController::Move);

	UInputAction* LookA = MakeAction(this, Actions, EInputActionValueType::Axis2D);
	Key(LookA, EKeys::Mouse2D);
	EI->BindAction(LookA, ETriggerEvent::Triggered, this, &AArenaPlayerController::Look);

	UInputAction* WheelA = MakeAction(this, Actions, EInputActionValueType::Axis1D);
	Key(WheelA, EKeys::MouseWheelAxis);
	EI->BindAction(WheelA, ETriggerEvent::Triggered, this, &AArenaPlayerController::Wheel);

	Button(EKeys::SpaceBar, &AArenaPlayerController::JumpStart, &AArenaPlayerController::JumpStop);
	Button(EKeys::LeftMouseButton, &AArenaPlayerController::FireStart, &AArenaPlayerController::FireStop);
	Button(EKeys::E, &AArenaPlayerController::AbilStart, &AArenaPlayerController::AbilStop);
	Button(EKeys::RightMouseButton, &AArenaPlayerController::AbilCancel);
	Button(EKeys::Q, &AArenaPlayerController::Ult);
	Button(EKeys::Tab, &AArenaPlayerController::ScoreOn, &AArenaPlayerController::ScoreOff);
	Button(EKeys::Escape, &AArenaPlayerController::ToggleMenu);
	Button(EKeys::M, &AArenaPlayerController::ToggleMenu); // Esc ends Play-In-Editor, so M opens the menu there
	Button(EKeys::One, &AArenaPlayerController::Op1);
	Button(EKeys::Two, &AArenaPlayerController::Op2);
	Button(EKeys::T, &AArenaPlayerController::Swap);
	Button(EKeys::Enter, &AArenaPlayerController::Start);
	Button(EKeys::R, &AArenaPlayerController::Rematch);
	Button(EKeys::Y, &AArenaPlayerController::SwapRematch);
	Button(EKeys::L, &AArenaPlayerController::Warmup);
	if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer())) Sub->AddMappingContext(Ctx, 0);
}

void AArenaPlayerController::BeginPlay()
{
	Super::BeginPlay();
	if (!IsLocalController()) return;
	if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
		if (Ctx) Sub->AddMappingContext(Ctx, 0);
	FArenaSettings::Get().Apply();
	SetInputMode(FInputModeGameOnly());
	// a fresh launch (not hosting or joined) opens on the menu, with the arena live behind it
	if (GetNetMode() == NM_Standalone) OpenMenu();
}

void AArenaPlayerController::EndPlay(const EEndPlayReason::Type R)
{
	if (MenuWidget.IsValid() && GEngine && GEngine->GameViewport) GEngine->GameViewport->RemoveViewportWidgetContent(MenuWidget.ToSharedRef());
	MenuWidget.Reset();
	Super::EndPlay(R);
}

AArenaCharacter* AArenaPlayerController::Char() const { return Cast<AArenaCharacter>(GetPawn()); }

void AArenaPlayerController::Move(const FInputActionValue& V)
{
	APawn* P = GetPawn(); if (!P || IsMenuOpen()) return;
	const FVector2D In = V.Get<FVector2D>();
	const FRotator Yaw(0, GetControlRotation().Yaw, 0);
	P->AddMovementInput(FRotationMatrix(Yaw).GetUnitAxis(EAxis::X), In.Y);
	P->AddMovementInput(FRotationMatrix(Yaw).GetUnitAxis(EAxis::Y), In.X);
}

void AArenaPlayerController::Look(const FInputActionValue& V)
{
	if (IsMenuOpen()) return;
	const FVector2D In = V.Get<FVector2D>();
	const float K = 0.11f * FArenaSettings::Get().Sens; // degrees per mouse count
	AddYawInput(In.X * K);
	AddPitchInput(In.Y * K);
}

void AArenaPlayerController::Wheel(const FInputActionValue& V) { if (AArenaCharacter* C = Char()) C->RotatePreview(V.Get<float>() > 0 ? 1.f : -1.f); }
void AArenaPlayerController::JumpStart() { if (AArenaCharacter* C = Char()) if (!IsMenuOpen()) C->Jump(); }
void AArenaPlayerController::JumpStop() { if (AArenaCharacter* C = Char()) C->StopJumping(); }
void AArenaPlayerController::FireStart() { if (AArenaCharacter* C = Char()) if (!IsMenuOpen()) C->SetFireHeld(true); }
void AArenaPlayerController::FireStop() { if (AArenaCharacter* C = Char()) C->SetFireHeld(false); }
void AArenaPlayerController::AbilStart() { if (AArenaCharacter* C = Char()) if (!IsMenuOpen()) C->PressAbility(); }
void AArenaPlayerController::AbilStop() { if (AArenaCharacter* C = Char()) C->ReleaseAbility(false); }
void AArenaPlayerController::AbilCancel() { if (AArenaCharacter* C = Char()) C->ReleaseAbility(true); }
void AArenaPlayerController::Ult() { if (AArenaCharacter* C = Char()) if (!IsMenuOpen()) C->PressUlt(); }
void AArenaPlayerController::ScoreOn() { bScoreboard = true; }
void AArenaPlayerController::ScoreOff() { bScoreboard = false; }
void AArenaPlayerController::ToggleMenu() { if (IsMenuOpen()) CloseMenu(); else OpenMenu(); }
void AArenaPlayerController::Op1() { PickOp(EArenaOp::Riptide); }
void AArenaPlayerController::Op2() { PickOp(EArenaOp::Clank); }
void AArenaPlayerController::Swap() { Server_SwapTeam(); }
void AArenaPlayerController::Start() { Server_Start(); }
void AArenaPlayerController::Rematch() { Server_Rematch(false); }
void AArenaPlayerController::SwapRematch() { Server_Rematch(true); }
void AArenaPlayerController::Warmup() { Server_Warmup(); }

void AArenaPlayerController::PickOp(EArenaOp Op)
{
	FArenaSettings& S = FArenaSettings::Get(); S.Op = Op == EArenaOp::Riptide ? 0 : 1; S.Save();
	Server_SetOp(Op);
}

void AArenaPlayerController::OpenMenu()
{
	if (IsMenuOpen() || !GEngine || !GEngine->GameViewport) return;
	const bool bInMatch = GetNetMode() != NM_Standalone;
	TSharedRef<SArenaMenu> M = SNew(SArenaMenu).PC(this).bInMatch(bInMatch);
	MenuWidget = M;
	GEngine->GameViewport->AddViewportWidgetContent(M, 50);
	bShowMouseCursor = true;
	FInputModeUIOnly Mode; Mode.SetWidgetToFocus(M); Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
	SetInputMode(Mode);
	if (AArenaCharacter* C = Char()) C->SetFireHeld(false);
}

void AArenaPlayerController::CloseMenu()
{
	if (MenuWidget.IsValid() && GEngine && GEngine->GameViewport) GEngine->GameViewport->RemoveViewportWidgetContent(MenuWidget.ToSharedRef());
	MenuWidget.Reset();
	bShowMouseCursor = false;
	SetInputMode(FInputModeGameOnly());
	FSlateApplication::Get().SetAllUserFocusToGameViewport();
}

FString AArenaPlayerController::TravelOptions() const
{
	const FArenaSettings& S = FArenaSettings::Get();
	FString Name = S.Name.Replace(TEXT("?"), TEXT("")).Replace(TEXT("="), TEXT("")).Replace(TEXT(" "), TEXT("_"));
	return FString::Printf(TEXT("?Name=%s?Op=%d"), *Name, S.Op);
}

void AArenaPlayerController::HostGame(int32 TeamSize, bool bBots, int32 Difficulty)
{
	CloseMenu();
	const FString Opt = FString::Printf(TEXT("listen?TeamSize=%d?Bots=%d?Diff=%d"), TeamSize, bBots ? 1 : 0, Difficulty) + TravelOptions();
	UGameplayStatics::OpenLevel(this, FName(TEXT("/Engine/Maps/Entry")), true, Opt);
}

void AArenaPlayerController::JoinGame(const FString& Address)
{
	if (Address.IsEmpty()) return;
	CloseMenu();
	const FString Url = (Address.Contains(TEXT(":")) ? Address : Address + TEXT(":7777")) + TravelOptions();
	ClientTravel(Url, TRAVEL_Absolute);
}

// ---- server side of the lobby commands ----
static AArenaGameMode* GMOf(const AActor* A) { return A->GetWorld()->GetAuthGameMode<AArenaGameMode>(); }
void AArenaPlayerController::Server_SetOp_Implementation(EArenaOp Op) { if (AArenaGameMode* GM = GMOf(this)) GM->SetOp(GetPlayerState<AArenaPlayerState>(), Op); }
void AArenaPlayerController::Server_SwapTeam_Implementation() { if (AArenaGameMode* GM = GMOf(this)) GM->SwapTeam(GetPlayerState<AArenaPlayerState>()); }
void AArenaPlayerController::Server_SetRules_Implementation(int32 TeamSize, bool bBots, int32 Difficulty) { if (AArenaGameMode* GM = GMOf(this)) GM->SetRules(GetPlayerState<AArenaPlayerState>(), TeamSize, bBots, Difficulty); }
void AArenaPlayerController::Server_Start_Implementation() { if (AArenaGameMode* GM = GMOf(this)) GM->StartMatch(GetPlayerState<AArenaPlayerState>()); }
void AArenaPlayerController::Server_Rematch_Implementation(bool bSwap) { if (AArenaGameMode* GM = GMOf(this)) GM->Rematch(GetPlayerState<AArenaPlayerState>(), bSwap); }
void AArenaPlayerController::Server_Warmup_Implementation() { if (AArenaGameMode* GM = GMOf(this)) GM->BackToWarmup(GetPlayerState<AArenaPlayerState>()); }
