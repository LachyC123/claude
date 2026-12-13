#include "ArenaMap.h"

namespace
{
	TArray<FArenaSolid> GSolids;
	TMap<FName, int32> GKindCount;

	struct FExtra { bool bSlope = false; bool bSlopeX = false; float A = 0, B = 0; int32 Gate = -1; bool bNoCam = false; bool bRail = false; };

	FArenaSolid& Add(const TCHAR* Kind, float X0, float X1, float Y0, float Y1, float Z0, float Z1, const FExtra& E = FExtra())
	{
		FArenaSolid S;
		S.Kind = FName(Kind);
		S.X0 = FMath::Min(X0, X1); S.X1 = FMath::Max(X0, X1); S.Y0 = Y0; S.Y1 = Y1; S.Z0 = FMath::Min(Z0, Z1); S.Z1 = FMath::Max(Z0, Z1);
		S.bSlope = E.bSlope; S.bSlopeX = E.bSlopeX; S.SlopeA = E.A; S.SlopeB = E.B; S.Gate = E.Gate; S.bNoCam = E.bNoCam; S.bRail = E.bRail;
		int32& C = GKindCount.FindOrAdd(S.Kind); S.N = ++C;
		GSolids.Add(S);
		return GSolids.Last();
	}
	/** west-side solid plus its east mirror */
	void Mir(const TCHAR* Kind, float X0, float X1, float Y0, float Y1, float Z0, float Z1, const FExtra& E = FExtra(), const TCHAR* EastKind = nullptr, float EastY1 = TNumericLimits<float>::Lowest())
	{
		Add(Kind, X0, X1, Y0, Y1, Z0, Z1, E);
		FExtra M = E;
		if (M.bSlope && M.bSlopeX) { M.A = E.B; M.B = E.A; }
		if (M.Gate >= 0) M.Gate = 1 - M.Gate;
		Add(EastKind ? EastKind : Kind, -X1, -X0, Y0, EastY1 > -1e30f ? EastY1 : Y1, Z0, Z1, M);
	}
	FExtra Slope(bool bX, float A, float B) { FExtra E; E.bSlope = true; E.bSlopeX = bX; E.A = A; E.B = B; return E; }
	FExtra NoCam() { FExtra E; E.bNoCam = true; return E; }
	FExtra Rail() { FExtra E; E.bRail = true; E.bNoCam = true; return E; }
	FExtra Gate(int32 T) { FExtra E; E.Gate = T; E.bNoCam = true; return E; }

	void Build()
	{
		const float WX0 = -30, WX1 = 30, WZ0 = -23.5f, WZ1 = 30;
		const float PDeep = -2.4f;
		// ---------------- ground ----------------
		Mir(TEXT("deck"), -30, -9, -6, 0, WZ0, WZ1);
		Add(TEXT("deck"), -9, 9, -6, 0, WZ0, -16);
		Add(TEXT("deck"), -9, 9, -6, 0, 14, WZ1);
		Add(TEXT("poolfloor"), -9, 9, -6, PDeep, -16, -2);
		Add(TEXT("poolramp"), -9, 9, -6, 0, -2, 14, Slope(false, PDeep, 0));
		// tiled island: tall block breaks pool-floor sightlines, low tier lets you hop up
		Add(TEXT("island"), -2.6f, 2.6f, -3, -0.1f, -5.6f, -1.4f);
		Add(TEXT("islandtier"), -1.7f, 1.7f, -3, -1.3f, -7.2f, -5.6f);
		// deep-end corner steps
		for (int32 i = 0; i < 6; i++)
		{
			const float ZHi = -9.f - i, ZLo = i == 5 ? -16.f : ZHi - 1.f;
			Mir(TEXT("poolstep"), -9, -7, -3, PDeep + 0.4f * (i + 1), ZLo, ZHi);
		}
		// ---------------- perimeter ----------------
		Mir(TEXT("wallW"), -30.6f, -30, 0, 14, WZ0, WZ1, FExtra(), TEXT("wallE"));
		Add(TEXT("wallN"), -30, 30, 0, 14, WZ0 - 0.5f, WZ0 + 0.5f);
		Add(TEXT("seawall"), -30, 30, 0, 1.1f, 30, 30.6f);
		Add(TEXT("skywall"), -30, 30, 1.1f, 14, 30.2f, 30.8f, NoCam());
		// ---------------- north: diving balcony ----------------
		const float BX0 = -12, BX1 = 12, BZ0 = -23, BZ1 = -15.5f, BY = 3.4f, BT = 0.4f;
		Add(TEXT("balcony"), BX0, BX1, BY - BT, BY, BZ0, BZ1);
		Add(TEXT("springboard"), -0.6f, 0.6f, 3.45f - 0.15f, 3.45f, -15.6f, -10.6f);
		Mir(TEXT("rail"), BX0, -1.0f, BY, BY + 0.95f, BZ1 - 0.15f, BZ1, Rail());
		Mir(TEXT("rail"), BX0, BX0 + 0.15f, BY, BY + 0.95f, -19.5f, BZ1, Rail());
		Mir(TEXT("pillar"), -6.3f, -5.7f, 0, BY - BT, -16.9f, -16.3f, NoCam());
		Mir(TEXT("pillar"), -11.9f, -11.3f, 0, BY - BT, -16.9f, -16.3f, NoCam());
		Mir(TEXT("stairs"), -20, -12, -1, BY, -23, -19.5f, Slope(true, 0, BY));
		Mir(TEXT("lockers"), -4.6f, -2.2f, 0, 2.0f, -22.9f, -22.1f);
		Add(TEXT("lockers"), -1.2f, 1.2f, 0, 2.0f, -20.4f, -19.4f);
		// ---------------- west: glass-roofed arcade (east: open-air cabins) ----------------
		const float AX0 = -30, AZ0 = -16, AZ1 = 12, AH = 4.4f, CH = 2.8f, T = 0.4f, DH = 2.7f;
		Mir(TEXT("arcadewall"), -15 - T, -15, 0, AH, AZ0, -12, FExtra(), TEXT("fence"), CH);
		Mir(TEXT("arcadewall"), -15 - T, -15, 0, AH, -9, 2, FExtra(), TEXT("fence"), CH);
		Mir(TEXT("arcadewall"), -15 - T, -15, 0, AH, 5, AZ1, FExtra(), TEXT("fence"), CH);
		for (float Z : { AZ0, AZ1 - T })
		{
			Mir(TEXT("arcadewall"), AX0, -24, 0, AH, Z, Z + T, FExtra(), TEXT("fence"), CH);
			Mir(TEXT("arcadewall"), -21, -15, 0, AH, Z, Z + T, FExtra(), TEXT("fence"), CH);
		}
		Add(TEXT("lintel"), -15 - T, -15, DH, AH, -12, -9);
		Add(TEXT("lintel"), -15 - T, -15, DH, AH, 2, 5);
		Add(TEXT("lintel"), -24, -21, DH, AH, AZ0, AZ0 + T);
		Add(TEXT("lintel"), -24, -21, DH, AH, AZ1 - T, AZ1);
		Add(TEXT("glassroof"), AX0, -15, AH, AH + 0.3f, AZ0, AZ1, NoCam());
		Add(TEXT("booth"), -24, -21, 0, 2.6f, -4, 0);
		const float Cab[7][2] = { {-14, -12.4f}, {-12.2f, -10.6f}, {-8, -6.4f}, {-6.2f, -4.6f}, {0.4f, 2.0f}, {2.2f, 3.8f}, {7.6f, 9.2f} };
		for (const auto& C : Cab) Add(TEXT("cabinet"), -29.6f, -28.7f, 0, 2.0f, C[0], C[1]);
		Add(TEXT("cabinetrow"), -18.8f, -17.2f, 0, 2.0f, -7.5f, -4.2f);
		Add(TEXT("cabinetrow"), -18.8f, -17.2f, 0, 2.0f, -1.8f, 1.0f);
		Add(TEXT("airhockey"), -28.3f, -26.6f, 0, 0.9f, 4.2f, 7.2f);
		Add(TEXT("claw"), -18.9f, -17.5f, 0, 2.2f, 7.2f, 8.6f);
		Add(TEXT("pintable"), -28.0f, -26.6f, 0, 1.2f, -10.4f, -8.2f);
		// east: striped changing cabins
		for (float Z = -14.6f; Z < 10.5f; Z += 2.3f) Add(TEXT("cabin"), 27.6f, 29.6f, 0, 2.6f, Z, Z + 2.1f);
		Add(TEXT("showers"), 21, 24, 0, 2.6f, -4, 0);
		const float Cb[7][2] = { {17.2f, -7.5f}, {17.2f, -5.3f}, {17.2f, -1.4f}, {24.8f, 5.4f}, {24.8f, 7.6f}, {21.6f, -12.4f}, {17.4f, 7.2f} };
		for (const auto& C : Cb) Add(TEXT("cabin"), C[0], C[0] + 2, 0, 2.6f, C[1], C[1] + 2.1f);
		Add(TEXT("bench"), 20.5f, 23.5f, 0, 0.5f, 4.2f, 5.0f);
		Add(TEXT("bench"), 25.2f, 26.0f, 0, 0.5f, -11.5f, -8.5f);
		// ---------------- spawn huts (team-gated doors) ----------------
		const float HX0 = -30, HX1 = -18, HZ0 = 16, HZ1 = 28, HH = 3.6f;
		Mir(TEXT("hutwall"), HX0, -25.5f, 0, HH, HZ0, HZ0 + T);
		Mir(TEXT("hutwall"), -22.5f, HX1, 0, HH, HZ0, HZ0 + T);
		Mir(TEXT("hutwall"), HX1 - T, HX1, 0, HH, HZ0, 20.5f);
		Mir(TEXT("hutwall"), HX1 - T, HX1, 0, HH, 23.5f, HZ1);
		Mir(TEXT("hutwall"), HX0, HX1, 0, HH, HZ1 - T, HZ1);
		Mir(TEXT("hutlintel"), -25.5f, -22.5f, DH, HH, HZ0, HZ0 + T);
		Mir(TEXT("hutlintel"), HX1 - T, HX1, DH, HH, 20.5f, 23.5f);
		Mir(TEXT("hutroof"), HX0, HX1, HH, HH + 0.3f, HZ0, HZ1, NoCam());
		Mir(TEXT("gate"), -25.5f, -22.5f, 0, DH, HZ0 + 0.1f, HZ0 + 0.3f, Gate(0));
		Mir(TEXT("gate"), HX1 - 0.3f, HX1 - 0.1f, 0, DH, 20.5f, 23.5f, Gate(0));
		// ---------------- promenades + south deck ----------------
		Mir(TEXT("lifeguard"), -12.6f, -11.6f, 0, 2.4f, 5.4f, 6.4f);
		Mir(TEXT("planter"), -14.6f, -13.4f, 0, 1.0f, -5.2f, -2.2f);
		Mir(TEXT("planter"), -14.6f, -13.4f, 0, 1.0f, 7.5f, 10.5f);
		for (int32 i = 0; i < 4; i++) Mir(TEXT("startblock"), -9.95f, -9.25f, 0, 0.45f, -13.9f + i * 2, -13.2f + i * 2);
		Add(TEXT("kiosk"), -3, 3, 0, 3.0f, 20, 23.5f);
		Mir(TEXT("scorepost"), -4.8f, -4.2f, 0, 9.5f, 28.3f, 28.9f, NoCam());
		Mir(TEXT("crate"), -12, -10.5f, 0, 1.3f, 24.5f, 26);
		Mir(TEXT("deckchairs"), -7.5f, -5.2f, 0, 0.9f, 25.2f, 26.4f);
		(void)WX0; (void)WX1;
	}

	// ---------------- nav ----------------
	TArray<FArenaNavNode> GNav;
	TMap<FString, int32> GNavByName;

	void Node(const FString& Name, float X, float Z, TArray<FName> Tags, bool bHi)
	{
		const float Y = ArenaMap::GroundAt(X, Z, bHi ? 5.f : 0.6f);
		FArenaNavNode N; N.Name = Name; N.Pos = ArenaMap::ToUE(X, Y, Z); N.Tags = MoveTemp(Tags);
		GNavByName.Add(Name, GNav.Num());
		GNav.Add(MoveTemp(N));
	}
	void Link(const FString& A, const FString& B, bool bOneWay = false, bool bDrop = false)
	{
		const int32* IA = GNavByName.Find(A); const int32* IB = GNavByName.Find(B);
		if (!IA || !IB) { UE_LOG(LogTemp, Error, TEXT("nav: missing %s or %s"), *A, *B); return; }
		const float Cost = FVector::Dist(GNav[*IA].Pos, GNav[*IB].Pos);
		GNav[*IA].Links.Add({ *IB, Cost, bDrop });
		if (!bOneWay) GNav[*IB].Links.Add({ *IA, Cost, false });
	}

	void BuildNav()
	{
		struct FS { const TCHAR* Name; float X, Z; TArray<FName> Tags; bool bHi; };
		const TArray<FS> Side = {
			{TEXT("spawn"), -24, 22, {"spawn"}, false}, {TEXT("hutN"), -24, 14, {}, false}, {TEXT("hutE"), -16.3f, 22, {}, false},
			{TEXT("sdeck"), -8, 17.2f, {}, false}, {TEXT("beach"), -5, 14.5f, {"pool"}, false}, {TEXT("alleyE"), -13.5f, 14, {}, false},
			{TEXT("alleyP"), -10.8f, 12.5f, {}, false}, {TEXT("promS"), -10.8f, 3.5f, {"prom"}, false}, {TEXT("promM"), -10.8f, -4, {"prom"}, false},
			{TEXT("promN"), -10.8f, -10.5f, {"prom"}, false}, {TEXT("promF"), -12.6f, -17.9f, {}, false}, {TEXT("doorSo"), -13.8f, 3.5f, {}, false},
			{TEXT("doorSi"), -16.6f, 3.5f, {"flank"}, false}, {TEXT("doorNo"), -13.8f, -10.5f, {}, false}, {TEXT("doorNi"), -16.6f, -10.5f, {"flank"}, false},
			{TEXT("flS"), -22.5f, 10, {"flank"}, false}, {TEXT("flSd"), -22.5f, 12.6f, {}, false}, {TEXT("flWs"), -25.3f, 2, {"flank"}, false},
			{TEXT("flWn"), -25.3f, -6.5f, {"flank"}, false}, {TEXT("flEs"), -20, 3.5f, {"flank"}, false}, {TEXT("flEn"), -20, -10.5f, {"flank"}, false},
			{TEXT("flN"), -22.5f, -13.5f, {"flank"}, false}, {TEXT("flNd"), -22.5f, -17.6f, {}, false}, {TEXT("stairB"), -20.9f, -21.2f, {}, false},
			{TEXT("stairT"), -11.4f, -21.2f, {"balcony"}, true}, {TEXT("balS"), -6.5f, -18.5f, {"balcony", "perch"}, true}, {TEXT("underS"), -8, -19.8f, {"under"}, false},
			{TEXT("rampM"), -5.5f, 7, {"pool"}, false}, {TEXT("pointS"), -4.2f, -0.5f, {"pool", "point"}, false}, {TEXT("deep"), -5.5f, -9.2f, {"pool"}, false},
			{TEXT("stepB"), -8, -8.2f, {"pool"}, false}, {TEXT("stepT"), -8, -15.2f, {}, false}, {TEXT("stepO"), -10.8f, -15.2f, {}, false},
			{TEXT("retreat"), -13, 19, {"retreat"}, false},
		};
		for (int32 SideSign : { -1, 1 })
		{
			const FString Sfx = SideSign < 0 ? TEXT("W") : TEXT("E");
			for (const FS& S : Side) Node(FString(S.Name) + Sfx, SideSign < 0 ? S.X : -S.X, S.Z, S.Tags, S.bHi);
		}
		Node(TEXT("rampC"), 0, 12, {"pool"}, false);
		Node(TEXT("pointC"), 0, 4.5f, {"pool", "point"}, false);
		Node(TEXT("pointN"), 0, -9.6f, {"pool"}, false);
		Node(TEXT("deepN"), 0, -13.5f, {"pool"}, false);
		Node(TEXT("sdeckC"), 0, 17.2f, {}, false);
		Node(TEXT("underC"), 0, -17.8f, {"under"}, false);
		Node(TEXT("balC"), 0, -19, {"balcony"}, true);
		Node(TEXT("balEdge"), 0, -16.2f, {"balcony", "perch"}, true);
		Node(TEXT("boardTip"), 0, -11.4f, {"balcony"}, true);

		for (const TCHAR* S : { TEXT("W"), TEXT("E") })
		{
			auto L = [S](const TCHAR* A, const TCHAR* B, bool bOW = false, bool bDrop = false)
			{
				Link(FString(A).Replace(TEXT("$"), S), FString(B).Replace(TEXT("$"), S), bOW, bDrop);
			};
			L(TEXT("spawn$"), TEXT("hutN$")); L(TEXT("spawn$"), TEXT("hutE$"));
			L(TEXT("hutE$"), TEXT("sdeck$")); L(TEXT("hutE$"), TEXT("retreat$")); L(TEXT("retreat$"), TEXT("sdeck$")); L(TEXT("retreat$"), TEXT("alleyE$"));
			L(TEXT("sdeck$"), TEXT("beach$")); L(TEXT("sdeck$"), TEXT("sdeckC")); L(TEXT("sdeck$"), TEXT("alleyP$"));
			L(TEXT("hutN$"), TEXT("alleyE$")); L(TEXT("hutN$"), TEXT("flSd$")); L(TEXT("flSd$"), TEXT("flS$"));
			L(TEXT("alleyE$"), TEXT("alleyP$")); L(TEXT("alleyP$"), TEXT("beach$")); L(TEXT("alleyP$"), TEXT("promS$"));
			L(TEXT("promS$"), TEXT("promM$")); L(TEXT("promM$"), TEXT("promN$")); L(TEXT("promN$"), TEXT("promF$"));
			L(TEXT("promS$"), TEXT("doorSo$")); L(TEXT("doorSo$"), TEXT("doorSi$")); L(TEXT("doorSi$"), TEXT("flEs$"));
			L(TEXT("promN$"), TEXT("doorNo$")); L(TEXT("doorNo$"), TEXT("doorNi$")); L(TEXT("doorNi$"), TEXT("flEn$"));
			L(TEXT("flS$"), TEXT("flEs$")); L(TEXT("flS$"), TEXT("flWs$")); L(TEXT("flWs$"), TEXT("flWn$")); L(TEXT("flEs$"), TEXT("flEn$"));
			L(TEXT("flWn$"), TEXT("flN$")); L(TEXT("flEn$"), TEXT("flN$")); L(TEXT("flN$"), TEXT("flNd$"));
			L(TEXT("flNd$"), TEXT("stairB$")); L(TEXT("flNd$"), TEXT("promF$")); L(TEXT("promF$"), TEXT("stairB$"));
			L(TEXT("stairB$"), TEXT("stairT$")); L(TEXT("stairT$"), TEXT("balS$")); L(TEXT("stairT$"), TEXT("balC")); L(TEXT("balS$"), TEXT("balC")); L(TEXT("balS$"), TEXT("balEdge"));
			L(TEXT("promF$"), TEXT("underS$")); L(TEXT("underS$"), TEXT("underC"));
			L(TEXT("beach$"), TEXT("rampC")); L(TEXT("beach$"), TEXT("rampM$")); L(TEXT("rampM$"), TEXT("pointC")); L(TEXT("rampM$"), TEXT("pointS$"));
			L(TEXT("pointS$"), TEXT("pointC")); L(TEXT("pointS$"), TEXT("deep$")); L(TEXT("deep$"), TEXT("pointN")); L(TEXT("deep$"), TEXT("stepB$")); L(TEXT("deep$"), TEXT("deepN"));
			L(TEXT("stepB$"), TEXT("stepT$")); L(TEXT("stepT$"), TEXT("stepO$")); L(TEXT("stepO$"), TEXT("promN$")); L(TEXT("stepO$"), TEXT("promF$"));
			L(TEXT("promM$"), TEXT("pointS$"), true, true); L(TEXT("promN$"), TEXT("deep$"), true, true); L(TEXT("promS$"), TEXT("rampM$"), true, true);
		}
		Link(TEXT("rampC"), TEXT("pointC")); Link(TEXT("rampC"), TEXT("sdeckC")); Link(TEXT("pointN"), TEXT("deepN"));
		Link(TEXT("balC"), TEXT("balEdge")); Link(TEXT("balEdge"), TEXT("boardTip")); Link(TEXT("boardTip"), TEXT("pointN"), true, true);
	}
}

const TArray<FArenaSolid>& ArenaMap::Solids()
{
	if (GSolids.Num() == 0) Build();
	return GSolids;
}

float ArenaMap::TopAt(const FArenaSolid& S, float X, float Z)
{
	if (!S.bSlope) return S.Y1;
	const float T = S.bSlopeX ? (X - S.X0) / (S.X1 - S.X0) : (Z - S.Z0) / (S.Z1 - S.Z0);
	return S.SlopeA + (S.SlopeB - S.SlopeA) * FMath::Clamp(T, 0.f, 1.f);
}

float ArenaMap::GroundAt(float X, float Z, float MaxY, int32 Team)
{
	float G = -50.f;
	for (const FArenaSolid& S : Solids())
	{
		if (X < S.X0 || X > S.X1 || Z < S.Z0 || Z > S.Z1) continue;
		if (S.Gate >= 0 && S.Gate == Team) continue;
		const float T = TopAt(S, X, Z);
		if (T <= MaxY && T > G) G = T;
	}
	return G;
}

const FArenaSpawn& ArenaMap::Spawn(int32 Team, int32 Index)
{
	static TArray<FArenaSpawn> S[2];
	if (S[0].Num() == 0)
	{
		const float Raw[2][3][3] = {
			{ {-26, 23.5f, -1.4f}, {-24, 21.5f, -1.57f}, {-21.5f, 23.5f, -1.3f} },
			{ {26, 23.5f, 1.4f}, {24, 21.5f, 1.57f}, {21.5f, 23.5f, 1.3f} },
		};
		for (int32 T = 0; T < 2; T++)
			for (int32 i = 0; i < 3; i++)
				S[T].Add({ ToUE(Raw[T][i][0], 0, Raw[T][i][1]) + FVector(0, 0, Arena::HalfH + 2.f), YawToUE(Raw[T][i][2]) });
	}
	return S[FMath::Clamp(Team, 0, 1)][FMath::Abs(Index) % 3];
}

bool ArenaMap::InCapture(const FVector& Feet)
{
	const FVector2D D(Feet.X - CapturePos.X, Feet.Y - CapturePos.Y);
	return D.SizeSquared() <= CaptureR * CaptureR && Feet.Z <= CaptureZMax;
}

const TArray<FArenaNavNode>& ArenaMap::Nav()
{
	if (GNav.Num() == 0) { Solids(); BuildNav(); }
	return GNav;
}

int32 ArenaMap::NavId(const FString& Name)
{
	Nav();
	const int32* I = GNavByName.Find(Name);
	return I ? *I : 0;
}

int32 ArenaMap::Nearest(const FVector& P, TFunctionRef<bool(const FArenaNavNode&)> Filter)
{
	const TArray<FArenaNavNode>& N = Nav();
	int32 Best = -1; float BD = 1e18f;
	for (int32 i = 0; i < N.Num(); i++)
	{
		if (!Filter(N[i])) continue;
		const float D = FVector::Dist2D(N[i].Pos, P) + FMath::Abs(N[i].Pos.Z - P.Z) * 4.f;
		if (D < BD) { BD = D; Best = i; }
	}
	return Best;
}

TArray<int32> ArenaMap::FindPath(int32 From, int32 To, TFunctionRef<float(const FArenaNavNode&)> Bias)
{
	const TArray<FArenaNavNode>& N = Nav();
	TArray<float> G; G.Init(1e18f, N.Num());
	TArray<int32> Came; Came.Init(-1, N.Num());
	TSet<int32> Open; Open.Add(From); G[From] = 0;
	const FVector T = N[To].Pos;
	while (Open.Num())
	{
		int32 Cur = -1; float CF = 1e18f;
		for (int32 I : Open) { const float F = G[I] + FVector::Dist2D(N[I].Pos, T); if (F < CF) { CF = F; Cur = I; } }
		if (Cur == To) break;
		Open.Remove(Cur);
		for (const FArenaNavLink& L : N[Cur].Links)
		{
			const float C = G[Cur] + L.Cost + FMath::Max(0.f, Bias(N[L.To]));
			if (C < G[L.To]) { G[L.To] = C; Came[L.To] = Cur; Open.Add(L.To); }
		}
	}
	TArray<int32> Path;
	if (G[To] >= 1e17f) return Path;
	for (int32 C = To; C != -1; C = Came[C]) Path.Insert(C, 0);
	return Path;
}
