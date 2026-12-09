---
title: Mechanics for UGEE: Concepts and Practice Prompts | AceIIIT
description: Mechanics for UGEE: what to understand in kinematics, laws of motion, energy, rotation, gravitation, SHM and fluids, with REAP-style practice prompts.
eyebrow: UGEE Physics
h1: Mechanics for UGEE: Build Intuition, Not Just Formulas
accent: Build Intuition
sub: Mechanics carries much of the UGEE physics priority list. Learn each chapter until you can predict what happens in a situation before you calculate it, and test yourself with scenario prompts like the ones below.
parent: Physics | /guides/ugee/physics
related: Physics for UGEE | /guides/ugee/physics ; Electrostatics and Current Electricity for UGEE | /guides/ugee/physics/electrodynamics ; UGEE REAP Preparation | /guides/ugee/reap ; UGEE Revision Strategy | /prepare/revision-strategy
cta: mock
layout: article
---

## Why mechanics matters for UGEE

Four of the six chapters in our Priority 1 physics list are mechanics: Kinematics, Rotational Motion, Gravitation and SHM. Laws of Motion, Conservation of Energy and Fluids sit in Priority 2. Based on the 2025 and 2026 paper analyses, SUPR physics had a strong focus on SHM, Fluids and Gravitation. Mechanics is also where REAP finds many of its scenarios, such as the Earth-tunnel SHM question in our [REAP guide](/guides/ugee/reap).

SUPR needs quick, accurate standard methods. REAP needs reasoning without numbers to lean on, which is what the practice prompts below train. They are our own, not taken from any UGEE paper.

Use the same sequence on every mechanics problem:

1. **Draw the situation:** a sketch, with directions marked.
2. **Choose the system:** decide which body or bodies you are analysing.
3. **Identify the forces:** a clean free-body diagram, in a frame you have named.
4. **Choose the principle:** forces, energy or momentum, whichever the question makes simplest.
5. **Solve, then check:** units, signs and limiting cases. Does the answer behave sensibly if a mass or angle goes to zero?

## Kinematics and laws of motion

What to understand: on a velocity-time graph, slope is acceleration and area is displacement. Horizontal and vertical motion of a projectile are independent, which is why a ball dropped and a ball fired horizontally from the same height land together when air resistance is ignored. Newton's laws hold in inertial frames; in an accelerating frame you must add a pseudo force.

> **Practice prompt 1:** From the top of a cliff, you throw one stone straight up and an identical stone straight down, both at the same speed. Ignoring air resistance, which one hits the ground moving faster?

They hit at the same speed. The stone thrown upward returns to the cliff-top level with its original speed, now moving down, and from there it repeats the other stone's motion. Energy says the same in one line: both start with the same kinetic energy at the same height, so v² = u² + 2gh for both. Only the time of flight differs.

> **Practice prompt 2:** You stand on a weighing scale in a lift that is moving upward but slowing down. Does the scale read more or less than your weight?

Less. Slowing while moving up means the acceleration points downward. The scale reading is the normal force N, and Newton's second law gives N = m(g - a), which is smaller than mg. The tempting wrong answer is "more", because the lift is moving up. Direction of velocity is not direction of acceleration.

## Work, energy and momentum

What to understand: the work-energy theorem, when mechanical energy is conserved (no friction or other non-conservative work), and when momentum is conserved (no net external force). In collisions momentum is conserved, but kinetic energy is conserved only if the collision is elastic.

> **Practice prompt 3:** Two frictionless ramps have the same height. One is steep, one is gentle. Identical blocks are released from rest at the top of each. Which block reaches the bottom faster, and which arrives with the greater speed?

Both arrive with the same speed, √(2gh), because the normal force does no work and only the height matters. The block on the steep ramp gets there first. On a ramp at angle θ the acceleration is g sinθ and the length is h/sinθ, so the time is (1/sinθ)√(2h/g), which grows as the ramp gets gentler.

## Rotational motion

What to understand: moment of inertia depends on how mass is distributed, not only on how much there is. Torque changes angular momentum, and angular momentum is conserved when the external torque about an axis is zero. In rolling without slipping, the contact point is momentarily at rest and v = ωR.

> **Practice prompt 4:** A solid sphere and a thin hollow sphere, of different masses and radii, are released together from rest on the same incline and roll without slipping. Which reaches the bottom first?

The solid sphere. For rolling, a = g sinθ / (1 + I/mR²). For a solid sphere I/mR² = 2/5, giving a = (5/7) g sinθ. For a thin hollow sphere I/mR² = 2/3, giving a = (3/5) g sinθ, which is smaller. Mass and radius cancel completely, so only the shape decides.

## Gravitation and simple harmonic motion

What to understand for gravitation: how the field and potential vary inside and outside a spherical mass, orbital speed, escape speed and energy in orbits. Escape speed does not depend on the direction of launch (ignoring air resistance), because it comes from energy, which is a scalar.

> **Practice prompt 5:** Astronauts in an orbiting space station float, yet a few hundred kilometres up, gravity is still close to 90 percent of its surface value. Why do they feel weightless?

They are in free fall. The station and everyone in it fall around the Earth with the same acceleration, so nothing pushes on the astronauts: there is no normal force. Weightlessness here is the absence of support, not the absence of gravity.

What to understand for SHM: motion is simple harmonic when the restoring force is proportional to displacement and directed towards equilibrium. Learn to spot that condition in unfamiliar setups, and know what the period depends on.

> **Practice prompt 6:** A pendulum clock that keeps perfect time at sea level is taken up a high mountain. Does it gain or lose time? A mass on a spring is taken to the Moon. Does its period change?

The pendulum clock loses time. Gravity is slightly weaker up the mountain, T = 2π√(L/g) becomes larger, and the clock ticks more slowly. The spring's period, T = 2π√(m/k), contains no g, so it is the same on the Moon. Only its equilibrium position shifts. Knowing which formula contains g, and why, is the whole question.

## Fluids

What to understand: Archimedes' principle (buoyant force equals the weight of fluid displaced), pressure with depth, the continuity equation, and Bernoulli's theorem with its conditions: steady, incompressible, non-viscous flow along a streamline. Surface tension and viscosity complete the chapter.

> **Practice prompt 7:** An ice cube floats in a glass of water filled to the brim. When it melts, does the water overflow? Now freeze a small pebble inside the ice cube, float it, and let it melt. What happens to the water level this time?

Pure ice: the level stays the same, so nothing overflows. Floating ice displaces exactly its own weight of water, and when it melts it becomes exactly that much water. With the pebble, the level falls. While floating, the pebble's weight is supported by displaced water, and since the pebble is denser than water, that displaced volume is more than the pebble's own volume. After melting, the pebble sinks and displaces only its own volume. The edge case is the lesson: change one assumption and the familiar result fails.

Work through these prompts, then test the same chapters under time pressure. A [free UGEE mock](MOCK) shows how long mechanics questions actually take you.

[[cta:mock]]

## Common mechanics mistakes

- **Wrong free-body diagram:** a missing normal force or an invented "force of motion". Draw the diagram every time, even when the problem looks easy.
- **Sign mistakes:** choose a positive direction at the start and keep it for velocity, acceleration and displacement.
- **Incorrect reference frame:** inside an accelerating lift or car, either add a pseudo force or work from the ground frame, never a mix.
- **Mixing approaches unnecessarily:** if energy answers the question in one line, a full force analysis only adds chances for error.
- **Ignoring stated conditions:** "frictionless", "rolling without slipping" and "uniform density" each decide which principle applies.

Log these mistakes as described in our [revision strategy](/prepare/revision-strategy). The [physics subject guide](/guides/ugee/physics) lists the full chapter priorities.

## Frequently asked questions

### Which mechanics chapters matter most for UGEE?

In our priority list, Kinematics, Rotational Motion, Gravitation and SHM are Priority 1, with Laws of Motion, Conservation of Energy and Fluids in Priority 2. Based on the 2025 and 2026 paper analyses, SUPR physics had a strong focus on SHM, Fluids and Gravitation.

### How do I build intuition in mechanics?

Before calculating, predict what will happen and why, then check the prediction with the maths. Ask what changes if one parameter changes, and where the usual result stops holding. The prompts on this page are built around exactly that.

### Are these practice prompts from real UGEE papers?

No. They are our own practice prompts, written to train the kind of reasoning REAP asks for. Use official sample papers and memory-based previous-year papers to understand the real style.

