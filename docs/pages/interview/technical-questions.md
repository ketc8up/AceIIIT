---
title: UGEE Technical Interview Questions: Follow-up Chains | AceIIIT
description: Prepare for UGEE technical interview questions in Maths, Physics and programming, with worked follow-up chains that take one concept to its limits.
eyebrow: UGEE Interview
h1: UGEE Technical Interview Questions
accent: Technical
sub: Technical questions in the UGEE interview rarely stop at the first answer. Prepare by taking a handful of core concepts deep enough to survive a chain of "why?", "what if?" and "can you generalise?".
parent: Interview | /interview
related: UGEE Interview Questions | /interview/ugee-interview-questions ; Problem Solving in the Interview | /interview/problem-solving ; The UGEE Interview | /interview/ugee-interview ; Mathematics for UGEE | /guides/ugee/mathematics
cta: interview
layout: article
---

A technical question in an interview is different from a question on paper. On paper, you write an answer and the question ends. In an interview, your answer is where the next question begins.

This guide shows how that works with three worked chains, one each from Physics, Mathematics and programming, and then explains how to prepare your own.

## Why one concept, taken deep, beats ten taken shallow

When we prepared, the temptation was to revise as many topics as possible. For the interview, that is the wrong instinct. An interviewer can find the edge of your understanding in any single topic within a few questions, so what matters is how far you can go before you reach that edge.

The follow-up engine looks like this:

1. **Question:** A standard concept or problem.
2. **Answer:** Your first response.
3. **Why?** Justify the step you relied on.
4. **What if?** A condition changes. Does your reasoning transfer?
5. **Can you generalise?** Find the principle that covers every case.

Preparing for this means picking core ideas from Class 11 and 12 and running each one through all five stages before the interview. The [UGEE syllabus guide](/guides/ugee-syllabus) is a good list to choose from.

## Worked chain 1: the simple pendulum

**Question:** What is the period of a simple pendulum?

**Answer:** T = 2π√(L/g), where L is the length and g is the acceleration due to gravity.

**Why?** For a bob displaced by angle θ, the restoring force along the arc is mg sin θ. For small angles, sin θ ≈ θ (in radians), so the restoring force becomes proportional to displacement. That is the condition for simple harmonic motion, and solving it gives ω = √(g/L), so T = 2π/ω = 2π√(L/g).

**What if the amplitude is large?** The approximation sin θ ≈ θ no longer holds. Since sin θ < θ for positive θ, the restoring force is weaker than the linear model predicts, so the pendulum takes longer: the period increases with amplitude, and the motion is periodic but not exactly simple harmonic.

**What if the pendulum is in a lift accelerating upwards at a?** In the lift's frame, the effective gravity is g + a, so T = 2π√(L/(g + a)) and the period decreases. If the lift is in free fall, the effective gravity is zero and the pendulum does not oscillate at all.

**Can you generalise?** Any system where the restoring force is proportional to displacement executes SHM, with T = 2π√(m/k), where k is the effective spring constant. The pendulum is one case, with k = mg/L. A mass on a spring, and the ball in a tunnel through a uniform Earth discussed in our [REAP guide](/guides/ugee/reap), are others.

Notice that every step after the first answer required understanding, not memory. That is what the chain is testing.

## Worked chain 2: summing natural numbers

**Question:** What is 1 + 2 + 3 + ... + n?

**Answer:** n(n + 1)/2.

**Why?** Write the sum forwards and backwards and add the two rows term by term. Every pair sums to n + 1, and there are n pairs, so twice the sum is n(n + 1).

**Can you prove it another way?** By induction. It holds for n = 1. If it holds for n = k, then adding k + 1 gives k(k + 1)/2 + (k + 1) = (k + 1)(k + 2)/2, which is the formula for n = k + 1.

**What if we sum only the odd numbers, 1 + 3 + 5 + ... up to n terms?** The answer is n². A good way to see it: each odd number adds an L-shaped border that grows a k × k square into a (k + 1) × (k + 1) square.

**Can you generalise?** The sum of squares is n(n + 1)(2n + 1)/6. You may not remember the derivation, and that is fine. Saying "I would guess it is a cubic in n, fit it with small cases, then prove it by induction" is a strong research-style answer.

For the chapters that produce chains like this, see our [Mathematics guide](/guides/ugee/mathematics).

## Worked chain 3: programming basics

If you have written code, expect the conversation to be about reasoning, not syntax. Here is a typical chain built on a simple function.

**Question:** Write a function to check whether a number is prime.

```python
def is_prime(n):
    if n < 2:
        return False
    i = 2
    while i * i <= n:
        if n % i == 0:
            return False
        i += 1
    return True
```

**Why do you stop at √n?** If n = a × b with a ≤ b, then a ≤ √n. So if n has any factor other than 1 and itself, it has one no larger than √n. Checking beyond that is wasted work.

**How long does it take?** About √n iterations in the worst case, which happens when n is prime.

**What if you need every prime up to a million?** Calling this function a million times repeats a lot of work. The Sieve of Eratosthenes is better: start with all numbers marked as possible primes, and for each prime, cross out its multiples. Each number is crossed out only by its prime factors, so the total work is far less.

**Can you generalise?** The broader idea is to avoid repeated work by reusing earlier results. The same idea appears in memoisation and dynamic programming.

### What about OS, networks and databases?

These are not part of the UGEE syllabus, and a Class 12 student is not expected to know them. The only time they matter is if you mention them. If your project used a database, be ready to explain why you chose it and how your data was organised. If you list "operating systems" as an interest, expect a question on it. Mention only what you can discuss in depth.

## How to build your own follow-up chains

You can create chains like these for any core concept. A good preparation routine for the weeks before the interview:

- **Pick a concept a day:** Choose from Newton's laws, conservation laws, SHM, electrostatics, current electricity, limits and derivatives, probability, and sequences.
- **Write the five stages:** Answer, why, two "what if" variations, and a generalisation.
- **Explain it aloud:** Without notes, as if to a friend. Where you hesitate is where you need to revise.
- **Ask a friend to push:** Have them keep asking "why?" until you cannot answer. Note where that happens.
- **Revisit the weak links:** Go back to NCERT or Resnick Halliday for the exact step you could not justify.

The weak links you find are exactly what to fix. For a structured way to rehearse the full conversation, see the [mock interview guide](/interview/mock-interview).

> **Key takeaway:** Do not prepare answers, prepare chains. For each core concept, know the result, why it is true, what changes when a condition changes, and the general principle behind it.

[[cta:interview]]

## Frequently asked questions

### What kind of technical questions are asked in the UGEE interview?

We do not claim to know specific questions. Prepare for the kind of technical discussion the interview is built around: core Class 11/12 Maths and Physics concepts taken deep through follow-ups, and programming basics if you know any.

### Do I need to know data structures and algorithms for UGEE?

Not as a requirement. UGEE's syllabus is Class 11 and 12 PCM. If you have programmed, knowing basics such as arrays, loops, recursion, searching and sorting, and how to reason about running time will help you discuss your work.

### How do I handle a follow-up I cannot answer?

Say clearly what you do know, then reason towards the rest out loud. "I am not sure, but if I assume X, then Y should follow" is a good answer. Interviewers often guide you from there.

### Which language should I use if asked to write code?

Use the language you are most comfortable with. Python is a common choice because it is short and readable, but clear logic matters far more than the language.
