---
title: UGEE Interview Questions 2027: Maths, Physics, Projects | AceIIIT
description: UGEE interview questions to practise in Maths, Physics, Programming, Projects and thinking problems, with what interviewers look for and how to answer.
eyebrow: UGEE Interview
h1: UGEE Interview Questions and How to Answer Them
accent: How to Answer Them
sub: Practise the kind of questions the UGEE interview is built around: Class 11/12 Maths and Physics, programming basics, your own projects and unfamiliar thinking problems. Each category below lists practice questions, what the interviewer wants to see, and how a strong answer is structured.
parent: Interview | /interview
related: Technical Interview Questions | /interview/technical-questions ; Problem Solving in the Interview | /interview/problem-solving ; Project Questions | /interview/project-questions ; UGEE Mock Interview | /interview/mock-interview
cta: interview
layout: article
---

There is no official question bank for the UGEE interview, and we will not pretend to give you one. The questions below are practice questions we wrote, built from Class 11 and 12 PCM, programming basics and your own work. They are not a list of questions from real interviews. Use them to train the habit the interview rewards: explaining why, not just what.

## How a strong interview answer is structured

Before the categories, learn the shape of a good answer. It works for almost every question in this guide.

1. **Restate and clarify:** Repeat the question in your own words and ask about anything ambiguous. "Are we assuming no air resistance?" is a good sign, not a weak one.
2. **State your assumptions:** Say them out loud before you use them, so the interviewer can follow and correct you early.
3. **Think aloud:** Narrate the approach as you go, including approaches you reject and why.
4. **Give the answer, then check it:** Test it with a limiting case, units, or a quick example.
5. **Handle the follow-up:** When the interviewer changes a condition, return to the principle rather than guessing a new formula.

A partial answer reasoned clearly is worth more than a confident guess. Our [problem-solving guide](/interview/problem-solving) covers what to do when you are stuck.

## Mathematics interview questions

Mathematics questions in an interview tend to start with a familiar result and then ask you to justify it.

**Practice questions:**

- Why is the derivative of sin x equal to cos x? Can you show it from first principles? (You will need the limit of sin h / h as h tends to 0, which equals 1.)
- Prove that √2 is irrational. Does the same argument work for √4? Where exactly does it break?
- Give an example of a function that is continuous everywhere but not differentiable at one point. (f(x) = |x| at x = 0.) Why does the derivative fail there?
- You toss a fair coin until you get the first head. What is the expected number of tosses? (2.) Can you derive it, not just state it?
- Why is the sum of the interior angles of an n-sided convex polygon equal to (n − 2) × 180°?

**What the interviewer is looking for:** Whether you know where a result comes from. Anyone can state the derivative of sin x. Explaining the first-principles limit, and why the limit of sin h / h is 1, shows real understanding.

**How to answer well:** Start from a definition, build one step at a time, and name each assumption. For the √2 proof, say upfront that it is a proof by contradiction and that the key fact is that if p² is even then p is even. Then, when asked about √4, you can point to exactly where it fails: 4 = 2², so no contradiction appears.

## Physics interview questions

Physics questions usually test physical intuition: can you predict what happens before you calculate it?

**Practice questions:**

- A 60 W bulb and a 100 W bulb, both rated for the same voltage, are connected in series. Which glows brighter, and why? (The 60 W bulb: it has the higher resistance, the current is the same in series, and power is I²R.)
- If you double the length of a simple pendulum, what happens to its period? (It increases by a factor of √2.) What changes on the Moon? What if the amplitude is large?
- An ice skater spinning with arms outstretched pulls her arms in and spins faster. Angular momentum is conserved, but her kinetic energy increases. Where does the extra energy come from? (From the work her muscles do pulling her arms inward.)
- Why do you feel weightless in a freely falling lift, even though gravity is still acting on you?
- Why is the electric field inside a conductor zero in electrostatic equilibrium? What would happen if it were not?

**What the interviewer is looking for:** Correct physical reasoning before formulas. The bulb question is a good test because the intuitive answer (the 100 W bulb) is wrong for the series case.

**How to answer well:** Identify the governing principle first ("this is conservation of angular momentum"), then reason qualitatively, then confirm with a formula if needed. For the skater question, separate what is conserved (angular momentum, since no external torque) from what is not (kinetic energy, since internal forces do work). For more on the chapters to revise, see our [Physics guide](/guides/ugee/physics).

## Programming interview questions

If you know some programming, expect basics and reasoning, not tricky syntax. If you do not, say so honestly; you will not be marked down for it as long as you do not claim otherwise.

**Practice questions:**

- How would you check whether a number n is prime? How can you make it faster? (Only test divisors up to √n.)
- How would you find whether a list contains a duplicate? Compare checking every pair, sorting first, and using a set.
- What is recursion? Write factorial recursively. What happens if you forget the base case?
- Why does binary search need a sorted list? Roughly how many steps does it need for a million elements? (About 20, because 2²⁰ is just over a million.)
- What is the difference between a program that is correct and one that is efficient? Give an example.

**What the interviewer is looking for:** Whether you can reason about an algorithm: why it works, when it fails and how its running time grows with input size.

**How to answer well:** Give the simplest correct approach first, then improve it. For duplicates: checking every pair takes about n² comparisons; sorting first takes about n log n; a set takes about n steps on average. Saying this progression out loud is more valuable than jumping to the best answer.

## Project interview questions

If you mention a project, it becomes fair material for questions. The five questions to prepare for every project are:

- **What did you build?** One or two sentences, no jargon.
- **Why did you build it?** The problem or curiosity behind it.
- **How does it work?** The main pieces and how they connect.
- **Why this approach?** The alternatives you considered and the trade-off you made.
- **What would you change?** An honest limitation and how you would fix it now.

**What the interviewer is looking for:** Ownership and honesty. Can you explain your own decisions, and are you clear about what you did yourself in a group project? Our [project questions guide](/interview/project-questions) covers this in detail, including what to do if you have no projects.

## Thinking questions

Some questions have nothing to do with the syllabus. They exist to watch you reason.

**Practice questions:**

- At 3:15, what is the angle between the hour and minute hands of a clock? (7.5°: the hour hand has moved a quarter of the way from 3 to 4.)
- You have a 3-litre and a 5-litre jug and unlimited water. How do you measure exactly 4 litres?
- Estimate how many times your heart beats in a year.
- Why are manhole covers usually round?
- A frog jumps forward 1 or 2 steps at a time. In how many ways can it reach step 7 without ever landing on step 4?

**What the interviewer is looking for:** How you break down something unfamiliar. A clean structure, sensible assumptions and a quick check matter more than speed.

**How to answer well:** Use the five-step structure at the top of this page. For estimation, write down each assumption with a round number, multiply, and check whether the result is sensible. The frog puzzle is worked through in full in our [problem-solving guide](/interview/problem-solving).

> **Key takeaway:** For every practice question, prepare three layers: the answer, why it is true, and what happens if one condition changes. That third layer is where the UGEE interview usually goes.

[[cta:interview]]

## Frequently asked questions

### Are these the actual questions asked in the UGEE interview?

No. These are practice questions we wrote to match the kind of thinking the interview checks: depth in Class 11/12 PCM, reasoning, programming basics and your own projects. Use them to practise explaining and handling follow-ups, not to memorise answers.

### Is chemistry asked in the UGEE interview?

We cannot say what any particular panel will ask. Since the programmes are computing-focused, most candidates prepare Mathematics, Physics, reasoning and programming most heavily. If you mention a Chemistry interest, be ready to discuss it in depth.

### Do I need to know programming for the UGEE interview?

UGEE does not test programming in the written exam, and many candidates have little coding experience. If you know some, prepare the basics in this guide. If you do not, say so honestly rather than bluffing.

### How should I answer a question I cannot solve?

Say what you understand, state your assumptions, try a simpler case and explain where you are stuck. Interviewers often give hints; use them and keep going. A clear partial approach usually says more about you than a guess.
