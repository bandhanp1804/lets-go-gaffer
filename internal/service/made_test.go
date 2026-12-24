package service_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/bandhanpatel/lets-go-gaffer/internal/myteam"
	"github.com/bandhanpatel/lets-go-gaffer/internal/service"
)

// made reads "101>201" and "110>206@80" (with the price paid) the way the header writes them.
func made(t *testing.T, pairs ...string) []myteam.SwapSpec {
	t.Helper()
	if len(pairs) == 0 {
		return nil
	}
	specs, err := myteam.ParseSwaps([]string{strings.Join(pairs, ",")})
	if err != nil {
		t.Fatal(err)
	}
	return specs
}

func squadNames(v service.MyTeamView) []string {
	return append(names(v.Starting), names(v.Bench)...)
}

// The squad is Own01-Own15 (ids 101-115, £6.0m each; 101 and 112 the goalkeepers, 102-105 and
// 113 defenders, 110, 111 and 115 the forwards) with £2.0m in the bank. The market is
// Mkt00-Mkt29 (ids 201-230): Mkt00 and Mkt24 are £4.5m goalkeepers, Mkt01 and Mkt25 £5.3m and
// Mkt02 a £6.1m defender, Mkt16 a £4.5m midfielder, Mkt05 an £8.5m forward. The squad has 5 free
// transfers.
func TestMyTeam_EnteredTransfers(t *testing.T) {
	const counted = -1 // transfers: not checked (a live squad has FPL's own count)
	tests := []struct {
		name       string
		made       []string
		live       bool
		wantSource string
		wantIn     []string // players the squad must then hold
		wantOut    []string // players it must no longer hold
		wantBank   string   // empty: not checked
		transfers  int      // transfers counted against the free ones, so the hit follows from them
		wantNote   string
	}{
		{
			name: "a like-for-like transfer is applied, with the money",
			made: []string{"101>201"}, wantSource: "entered",
			wantIn: []string{"Mkt00"}, wantOut: []string{"Own01"}, wantBank: "£3.5m", transfers: 1,
			wantNote: "plus the 1 transfer you entered (Own01 → Mkt00)",
		},
		{
			name: "two at once",
			made: []string{"101>201", "110>206"}, wantSource: "entered",
			wantIn: []string{"Mkt00", "Mkt05"}, wantOut: []string{"Own01", "Own10"}, wantBank: "£1.0m", transfers: 2,
			wantNote: "the 2 transfers you entered",
		},
		{
			name: "a chain (A for B, then B for C) is two transfers, as on FPL",
			made: []string{"101>201", "201>225"}, wantSource: "entered",
			wantIn: []string{"Mkt24"}, wantOut: []string{"Own01", "Mkt00"}, wantBank: "£3.5m", transfers: 2,
			wantNote: "the 2 transfers you entered",
		},
		{
			name: "buying the first player back is two transfers, at today's price",
			made: []string{"101>201", "201>101"}, wantSource: "entered",
			wantIn: []string{"Own01"}, wantOut: []string{"Mkt00"}, wantBank: "£2.0m", transfers: 2,
			wantNote: "the 2 transfers you entered",
		},
		{
			name: "transfers past the free ones cost a hit",
			made: []string{"101>201", "112>225", "102>202", "103>203", "104>226", "106>217"}, wantSource: "entered",
			wantIn: []string{"Mkt00", "Mkt24", "Mkt01", "Mkt02", "Mkt25", "Mkt16"}, wantBank: "£7.8m", transfers: 6,
			wantNote: "the 6 transfers you entered",
		},
		{
			name: "the price paid is what the bank paid, not today's price",
			made: []string{"110>206@80"}, wantSource: "entered",
			wantIn: []string{"Mkt05"}, wantBank: "£0.0m", transfers: 1,
		},
		{
			name: "a bank below zero (prices moved since) is reported, not refused",
			made: []string{"110>206"}, wantSource: "entered",
			wantIn: []string{"Mkt05"}, transfers: 1,
			wantNote: "below zero",
		},
		{
			name: "one whose player sold is not in the squad is skipped, not refused",
			made: []string{"150>201"}, wantSource: "public",
			wantOut: []string{"Mkt00"}, wantBank: "£2.0m",
			wantNote: "the player sold is not in your squad",
		},
		{
			name: "one that breaks the squad's shape is skipped, not refused",
			made: []string{"101>202"}, wantSource: "public",
			wantIn: []string{"Own01"}, wantBank: "£2.0m",
			wantNote: "break FPL's squad rules",
		},
		{
			name: "only the ones that fit are applied",
			made: []string{"101>202", "110>206@80"}, wantSource: "entered",
			wantIn: []string{"Own01", "Mkt05"}, wantBank: "£0.0m", transfers: 1,
			wantNote: "break FPL's squad rules",
		},
		{
			name: "one FPL's squad already shows (after the deadline) is not applied twice",
			made: []string{"199>101"}, wantSource: "public",
			wantIn: []string{"Own01"}, wantBank: "£2.0m",
			wantNote: "already in FPL's squad",
		},
		{
			name:       "nothing entered: the public squad, saying how to include recent transfers",
			wantSource: "public", wantIn: []string{"Own01"}, wantBank: "£2.0m",
			wantNote: "enter the transfers you have made",
		},
		{
			name: "a live squad already has them: they are not applied",
			made: []string{"101>201"}, live: true, wantSource: "live",
			wantIn: []string{"Own01"}, wantOut: []string{"Mkt00"}, transfers: counted,
			wantNote: "not applied: the live squad already includes",
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			o := rigOpts{}
			if tc.live {
				o = rigOpts{live: &fakeLive{team: liveTeam(9, 1, 2, 4)}, session: token(testNow.Add(47 * time.Minute))}
			}
			r := newRig(t, o)
			before, err := r.svc.MyTeam(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			ctx := service.WithViewer(context.Background(), service.Viewer{Made: made(t, tc.made...)})

			got, err := r.svc.MyTeam(ctx)

			if err != nil {
				t.Fatalf("entered transfers must never fail the request: %v", err)
			}
			if got.Source != tc.wantSource || (tc.wantBank != "" && got.Bank != tc.wantBank) {
				t.Errorf("source %q bank %q, want %q %q", got.Source, got.Bank, tc.wantSource, tc.wantBank)
			}
			have := squadNames(got)
			if len(have) != 15 {
				t.Fatalf("squad has %d players", len(have))
			}
			for _, n := range tc.wantIn {
				if !slices.Contains(have, n) {
					t.Errorf("%s should be in the squad %v", n, have)
				}
			}
			for _, n := range tc.wantOut {
				if slices.Contains(have, n) {
					t.Errorf("%s should not be in the squad %v", n, have)
				}
			}
			if tc.transfers != counted {
				free := before.FreeTransfers
				wantHit := 4 * max(0, tc.transfers-free)
				if got.TransfersMade != tc.transfers || got.FreeTransfers != max(free-tc.transfers, 0) || got.HitSoFar != wantHit {
					t.Errorf("transfers %d free left %d hit %d; want %d, %d, %d (from %d free)",
						got.TransfersMade, got.FreeTransfers, got.HitSoFar, tc.transfers, max(free-tc.transfers, 0), wantHit, free)
				}
			}
			if tc.wantNote != "" && !hasNote(got.Notes, tc.wantNote) {
				t.Errorf("notes %v should mention %q", got.Notes, tc.wantNote)
			}
		})
	}
}

// The hit case makes 6 transfers: the fixture must have fewer free ones, or it checks no hit.
func TestMyTeam_EnteredTransfersHitCaseGoesPastTheFreeOnes(t *testing.T) {
	r := newRig(t, rigOpts{})
	v, err := r.svc.MyTeam(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if v.FreeTransfers >= 6 {
		t.Fatalf("the fixture has %d free transfers: the hit case needs fewer than 6", v.FreeTransfers)
	}
}

func TestMyTeam_SquadsWithAndWithoutEnteredTransfersAreCachedApart(t *testing.T) {
	with := service.Viewer{Made: []myteam.SwapSpec{{Out: "101", In: "201"}}}
	tests := []struct {
		name          string
		first, second service.Viewer
		wantSecond    string // the second request's source
	}{
		{"with, then without", with, service.Viewer{}, "public"},
		{"without, then with", service.Viewer{}, with, "entered"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := newRig(t, rigOpts{})
			if _, err := r.svc.MyTeam(service.WithViewer(context.Background(), tc.first)); err != nil {
				t.Fatal(err)
			}

			got, err := r.svc.MyTeam(service.WithViewer(context.Background(), tc.second))

			if err != nil {
				t.Fatal(err)
			}
			if got.Source != tc.wantSecond || slices.Contains(squadNames(got), "Mkt00") != (tc.wantSecond == "entered") {
				t.Errorf("source %q squad %v: the cached squad of the first request was served", got.Source, squadNames(got))
			}
		})
	}
}
