---
title: Calculus for UGEE: Derivatives, Integrals and Area | AceIIIT
description: Calculus for UGEE: limits, applications of derivatives, integration, area under curves and differential equations, with worked practice problems.
eyebrow: UGEE Mathematics
h1: Calculus for UGEE: What to Master and How to Practise
accent: What to Master
sub: Applications of Derivatives and Area Under Curves are Priority 1 for UGEE, with Integration, Differential Equations and Limits in Priority 2. Learn what each tool means, then practise choosing the right one quickly.
parent: Mathematics | /guides/ugee/mathematics
related: Mathematics for UGEE | /guides/ugee/mathematics ; Probability for UGEE | /guides/ugee/mathematics/probability ; UGEE Syllabus and Important Chapters | /guides/ugee-syllabus ; UGEE Study Plan for SUPR and REAP | /prepare/study-plan
cta: mock
layout: article
---

## Where calculus sits in UGEE

Calculus takes up a large part of our UGEE maths priority list. Applications of Derivatives and Area Under Curves are Priority 1. Integration, Differential Equations and Limits are Priority 2. Together they span most of Class 12 maths, from Continuity and Differentiability to Differential Equations.

In SUPR, calculus questions are mostly around JEE Main level. In REAP, maths sits between JEE Main and JEE Advanced, with MCQ-type numericals closer to Advanced in style. Students usually struggle less with the rules of calculus than with choosing the right method, handling the algebra, and interpreting what a derivative or integral actually means.

The worked problems below are our own, written for practice and not taken from any UGEE paper. Try each one before reading the solution.

## Limits and continuity

What to know: the standard limits, such as sin x / x and (e^x - 1)/x both tending to 1 as x tends to 0, the algebra of limits, L'Hôpital's rule for 0/0 and ∞/∞ forms, and series expansions. Continuity at a point means the limit exists and equals the function's value there.

> **Practice problem 1:** Find the limit of (e^x - 1 - x) / x² as x tends to 0.

Substituting x = 0 gives 0/0. Using the expansion e^x = 1 + x + x²/2 + x³/6 + ..., the numerator becomes x²/2 + x³/6 + ..., so the expression is 1/2 + x/6 + ..., which tends to **1/2**. L'Hôpital's rule twice gives the same answer: (e^x - 1)/(2x), then e^x/2, which equals 1/2 at x = 0. Two methods agreeing is a useful check under exam conditions.

## Applications of derivatives

This is Priority 1, so give it real time. What to know: rate of change, increasing and decreasing functions, tangents and normals, and maxima and minima with the first and second derivative tests. Also learn to read graphs: if f′(x) is positive and f″(x) is negative, the function is increasing, but at a decreasing rate.

> **Practice problem 2:** From a square sheet of side 12 cm, equal squares of side x are cut from each corner and the sides are folded up to make an open box. Find the value of x that maximises the volume, and the maximum volume.

The base is (12 - 2x) by (12 - 2x) and the height is x, so V = x(12 - 2x)², with 0 less than x less than 6. Differentiating, dV/dx = (12 - 2x)² - 4x(12 - 2x) = (12 - 2x)(12 - 6x). This is zero at x = 6, which gives no box, or at x = 2. For x just below 2 the derivative is positive and just above 2 it is negative, so x = 2 is a maximum. The volume is 2 × 8² = **128 cm³**.

> **Practice problem 3:** A spherical balloon is inflated at 100 cm³ per second. How fast is its radius increasing when the radius is 5 cm?

V = (4/3)πr³, so dV/dt = 4πr² × dr/dt. Substituting, 100 = 4π × 25 × dr/dt, so dr/dt = **1/π cm per second**, about 0.32 cm per second. Notice that the radius grows more slowly as the balloon gets bigger, because the same volume is spread over a larger surface. That kind of interpretation is what REAP-style questions ask for.

## Integration and area under curves

Integration is Priority 2 and Area Under Curves is Priority 1, and the second depends entirely on the first. What to know: standard integrals, substitution, integration by parts, partial fractions, the properties of definite integrals, and setting up an area correctly.

> **Practice problem 4:** Find the area enclosed between the curves y = x and y = x².

The curves meet where x = x², that is at x = 0 and x = 1. Between them, x is greater than x² (at x = 1/2, x = 0.5 while x² = 0.25). The area is the integral from 0 to 1 of (x - x²) dx = [x²/2 - x³/3] from 0 to 1 = 1/2 - 1/3 = **1/6**.

> **Note:** A definite integral and an area are not the same thing. The integral of sin x from 0 to 2π is 0, because the region below the axis counts as negative. The area enclosed between sin x and the x-axis over the same interval is 4. Always sketch the curves first and decide which one is on top in each interval.

## Differential equations

What to know: order and degree, variable separable equations, homogeneous equations and linear first-order equations with an integrating factor. Differential equations also connect maths to physics, which makes them good material for REAP-style thinking.

> **Practice problem 5:** The number of undecayed nuclei N in a radioactive sample satisfies dN/dt = -λN. Find N as a function of time if N = N₀ at t = 0, and find the half-life.

Separate the variables: dN/N = -λ dt. Integrating gives ln N = -λt + C, and the initial condition gives C = ln N₀, so **N = N₀e^(-λt)**. For the half-life, set N = N₀/2: e^(-λT) = 1/2, so **T = ln 2 / λ**. The half-life does not depend on how much material you start with, and after three half-lives one-eighth remains. The same equation, with different letters, describes a capacitor discharging and a body cooling towards room temperature.

## How to practise calculus for UGEE

Calculus improves with deliberate progression, not with volume alone.

1. **Concept:** understand what the derivative or integral means in the situation, not only how to compute it.
2. **Direct problems:** one idea at a time, until standard methods are automatic.
3. **Mixed problems:** questions that combine, for example, derivatives with inequalities or integration with geometry.
4. **Timed problems:** JEE Main PYQs under a clock, which is the core of SUPR practice.
5. **Unfamiliar problems:** easy-to-medium JEE Advanced questions, for the REAP level. You do not need the hardest ones.

> **Key takeaway:** Most lost marks in calculus come from choosing the wrong method or misreading what is being asked, not from forgetting a formula. Sketch, interpret, then calculate.

Integration in particular can be time-consuming. In a timed paper, if a question needs a long integration and you are not sure of the approach, mark it and come back after the quicker marks. A [free UGEE mock](MOCK) shows exactly how much time calculus questions take you.

[[cta:mock]]

Record every calculus error in a mistake notebook with the step where your reasoning went wrong, as described in our [revision strategy](/prepare/revision-strategy). For the full list of maths priorities, see the [mathematics subject guide](/guides/ugee/mathematics).

## Frequently asked questions

### Which calculus topics are most important for UGEE?

In our priority list, Applications of Derivatives and Area Under Curves are Priority 1. Integration, Differential Equations and Limits are Priority 2. Continuity and differentiability support all of them.

### What level of calculus does UGEE expect?

SUPR calculus is mostly around JEE Main level. REAP maths sits between JEE Main and JEE Advanced, so practise the harder end of JEE Main and easy-to-medium JEE Advanced problems.

### How do I get faster at integration?

Learn the standard forms until they are automatic, practise recognising which technique fits a given integrand, and do timed sets. If an integral is taking too long in a mock, skip it and return later.

### Are these worked problems from UGEE papers?

No. They are our own practice problems, each with a full solution. Use official sample papers and memory-based previous-year papers to understand the real question style.
