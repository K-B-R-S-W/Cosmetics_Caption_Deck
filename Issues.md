Phase order conflict. §7.6, §7.9 and §13 step 12 put Legacy/FM paste and SRT import in Phase 2. But the converter, the font catalog and the approved font list are built in Phase 3A (§8A), which §8A.6 says starts only after Phase 3. Phase 2 can't import FM text without fm2uni() and the mapping tables. Either pull the converter and mapping module forward into Phase 2, or move FM import into 3A and keep Phase 2 to Unicode SRT only.

Gaps

Common letters are unmapped. The unmapped list includes ඊ and ඕ, which appear in everyday Sinhala words.

Clipboard font names aren't in the catalog. Paste detection depends on matching names like "FM Abhaya", "FMAbhaya" or the 4u- variants. §8.1 says to use curated names, not embedded ones. Add a clipboardFamilyNames field per font, otherwise the run-by-run detection in §7.6 has nothing to match against.
No rule for bold. The prototype and the style presets use weight 700. FM fonts probably have one weight, so the browser would fake bold, which looks different and could break preview/export parity. State the policy: disable bold for FM fonts, or allow faux bold and test it.
Typing FM in the editor isn't addressed. You asked about it and I said yes, but the plan neither includes it nor lists it as out of scope. Decide which.
The latency budget has undefined terms. "Maximum supported caption" in the 5 ms gate has no value, and 10% of a frame interval is about 1.7 ms at 60 fps. Define the caption size and the test frame rates.

Smaller points

§7.6 calls Pkao a "false-negative risk" and elsewhere a "false-English guess". Use one term.