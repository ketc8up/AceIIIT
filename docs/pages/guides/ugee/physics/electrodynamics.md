---
title: Electrostatics and Current Electricity for UGEE | AceIIIT
description: Electrostatics and current electricity for UGEE: field versus potential, capacitors, circuits and internal resistance, with prompts that build intuition.
eyebrow: UGEE Physics
h1: Electrostatics and Current Electricity for UGEE
accent: Current Electricity
sub: Current Electricity is a Priority 1 chapter for UGEE and Electrostatics is Priority 2. Learn both through physical intuition first, then equations, then application, and test yourself on prompts where the obvious answer is wrong.
parent: Physics | /guides/ugee/physics
related: Physics for UGEE | /guides/ugee/physics ; Mechanics for UGEE | /guides/ugee/physics/mechanics ; UGEE REAP Preparation | /guides/ugee/reap ; UGEE Syllabus and Important Chapters | /guides/ugee-syllabus
cta: mock
layout: article
---

## Why this unit matters for UGEE

In our UGEE physics priorities, Current Electricity is Priority 1 and Electrostatics is Priority 2. Together they cover the first three chapters of Class 12 physics: Electric Charges and Fields, Electrostatic Potential and Capacitance, and Current Electricity. They are also the base for magnetism and electromagnetic induction later in the year.

The approach that works here is physical intuition, then the equation, then the application. Most errors in this unit are not algebra. They come from confusing field with potential, losing track of directions, or assuming something about a circuit that the question never said.

The practice prompts below are our own, written to train REAP-style reasoning. They are not taken from any UGEE paper. Try to answer each one before reading the explanation.

## Electric field and potential

What to understand: field is a vector, potential is a scalar. The field points in the direction in which potential decreases fastest, and equipotential surfaces are always perpendicular to field lines. Gauss's law gives the field quickly for symmetric charge distributions, and inside a conductor in equilibrium the field is zero.

> **Practice prompt 1:** At the midpoint between charges +q and -q, is the field zero? Is the potential zero? Now answer the same two questions for the midpoint between two equal charges +q and +q.

Between +q and -q, the potential is zero, because the two contributions are equal in size and opposite in sign. The field is not zero: both charges push and pull a test charge the same way, towards -q, so the fields add. Between +q and +q, it is the reverse. The two fields cancel, but the potentials, being scalars of the same sign, add to a non-zero value. Zero field does not mean zero potential, and zero potential does not mean zero field.

> **Practice prompt 2:** A hollow metal sphere carries a charge Q on its surface. What are the field and the potential at its centre?

The field is zero everywhere inside. The potential is not zero: it is the same everywhere inside, equal to its value at the surface, kQ/R. With no field inside, no work is needed to move a charge around in there, so the potential cannot change from point to point. This is the principle behind electrostatic shielding.

## Capacitors

What to understand: C depends only on geometry and the medium between the plates, not on the charge stored. Everything else follows from asking which quantity is held fixed. If the battery is disconnected, the charge Q cannot change. If it stays connected, the voltage V cannot change.

> **Practice prompt 3:** A parallel-plate capacitor is charged by a battery. A dielectric slab of constant K is then inserted to fill the gap completely. What happens to the charge, voltage, field between the plates and stored energy if (a) the battery was disconnected first, and (b) the battery stays connected?

| Quantity | (a) Battery disconnected, Q fixed | (b) Battery connected, V fixed |
|---|---|---|
| Capacitance | Becomes K times | Becomes K times |
| Charge | Unchanged | Becomes K times |
| Voltage | Falls to 1/K | Unchanged |
| Field between plates | Falls to 1/K | Unchanged (E = V/d) |
| Stored energy | Falls to 1/K (U = Q²/2C) | Becomes K times (U = CV²/2) |

The energy formula you choose must match the fixed quantity. In case (a), the energy drops because the field does work pulling the slab in. A question that hides "after disconnecting the battery" in the middle of a long sentence is testing whether you noticed.

## Current electricity and circuits

What to understand: Ohm's law and resistivity, series and parallel combinations, Kirchhoff's junction rule (conservation of charge) and loop rule (conservation of energy), the Wheatstone bridge, electrical power, and the internal resistance of a real cell, which makes its terminal voltage V = E - Ir.

> **Practice prompt 4:** A 60 W bulb and a 100 W bulb, both rated for the same mains voltage, are connected in series across the mains. Which glows brighter? Assume their resistances stay constant.

The 60 W bulb. From P = V²/R at rated voltage, the lower-wattage bulb has the higher resistance. In series both carry the same current, so the power in each is I²R, and the bulb with the larger R gets more power. Connected in parallel across the mains, the result flips and the 100 W bulb is brighter. The rating tells you the resistance, not the brightness in every circuit.

> **Practice prompt 5:** A bird perches on a single high-voltage power line. Why does it not get a shock?

Its two feet are on the same wire, a few centimetres apart. The resistance of that short length of wire is tiny, so the potential difference between the feet is tiny, and almost no current flows through the bird. Danger comes from a potential difference across the body, for example touching the line and something earthed at the same time, not from a high potential on its own.

> **Practice prompt 6:** When a car's starter motor turns on, the headlights dim for a moment. Why?

The starter motor draws a very large current from the battery. The terminal voltage is E - Ir, so a large current means a large drop across the battery's internal resistance, and the voltage available to the headlights falls. The same idea explains why maximum power is delivered to an external resistor when its resistance equals the internal resistance r.

Once you can answer these without hesitating, check your speed on full papers. A [free UGEE mock](MOCK) shows time spent per question, so you can see whether circuit problems are slowing you down.

[[cta:mock]]

## Beyond the core: magnetism and induction

Moving Charges and Magnetism, Electromagnetic Induction and Alternating Current build directly on this unit. One habit carries over: always ask what is changing and what opposes the change.

> **Practice prompt 7:** A strong magnet dropped down a vertical copper pipe falls much more slowly than one dropped outside it, even though copper is not magnetic. Why?

As the magnet falls, the magnetic flux through each section of the pipe changes, inducing circular eddy currents in the copper. By Lenz's law these currents produce a magnetic field that opposes the change, which means opposing the magnet's motion. Cut a slit along the length of the pipe and the effect weakens, because the eddy currents can no longer circulate freely.

## Common mistakes in electrostatics and circuits

- **Direction errors:** field lines point from positive to negative charge, and conventional current flows opposite to electron flow. Draw arrows before writing equations.
- **Sign conventions:** in Kirchhoff's loop rule, fix a direction of traversal and apply the sign of each potential rise and drop consistently.
- **Confusing potential and field:** a scalar and a vector behave differently when contributions add, as prompt 1 shows.
- **Circuit assumptions:** do not assume an ideal cell, an ideal ammeter (zero resistance) or an ideal voltmeter (infinite resistance) unless the question says so.
- **Wrong energy formula for capacitors:** decide first whether Q or V is fixed.

Add each of these to your mistake notebook when it happens. Our [revision strategy](/prepare/revision-strategy) explains a format that makes them easy to revisit, and the [mechanics guide](/guides/ugee/physics/mechanics) uses the same prompt-based approach for the rest of the priority list.

## Frequently asked questions

### Is current electricity important for UGEE?

Yes. Current Electricity is in our Priority 1 list for UGEE physics, and Electrostatics is in Priority 2. Both are Class 12 chapters that also underpin magnetism and electromagnetic induction.

### How should I study electrostatics for REAP?

Focus on what field and potential mean physically, how they differ, and which quantity stays fixed in a given situation. Practise predicting the outcome before calculating, then check with the equations.

### What are the most common mistakes in circuit questions?

Direction and sign errors in Kirchhoff's laws, ignoring internal resistance when it is given, and assuming ideal meters or cells that the question never stated. Drawing the circuit and marking currents before writing equations prevents most of them.

### Are these practice prompts from UGEE papers?

No. They are our own prompts, written to build the reasoning REAP asks for. Use official sample papers and memory-based previous-year papers to see the real question style.
