---
title: Problem Solving in the UGEE Interview: Think Aloud | AceIIIT
description: Problem solving in the UGEE interview is judged on how you think. Learn a six-step framework, estimation, what to do when stuck, and a worked puzzle.
eyebrow: UGEE Interview
h1: Problem Solving in the UGEE Interview
accent: Problem Solving
sub: In the interview, the answer is only half of what is judged. The other half is how you got there, so learn to make your reasoning visible: understand, clarify, plan, solve, test and explain, out loud.
parent: Interview | /interview
related: UGEE Interview Questions | /interview/ugee-interview-questions ; Technical Interview Questions | /interview/technical-questions ; UGEE Mock Interview | /interview/mock-interview ; Understanding REAP | /guides/ugee/reap
cta: interview
layout: article
---

In the written exam, nobody sees your rough work. In the interview, your rough work is the main thing being assessed. The interviewer is not only asking "did you get the answer?" but also "how did you approach a problem you had never seen?"

This guide gives you a framework for that, shows how to handle estimation questions and dead ends, and walks through a complete example of reasoning aloud.

## What the interviewer is actually watching

UGEE leads into research-oriented dual degree programmes, and research is mostly about making progress on problems without a known method. The interview is a short sample of that. So beyond correctness, the interviewer is watching:

- **Approach:** Do you have a sensible first move, or do you start calculating randomly?
- **Clarity:** Can someone follow your reasoning as you speak?
- **Self-checking:** Do you test your answer, or just announce it?
- **Response to hints:** When nudged, do you take the hint and build on it?
- **Honesty:** Do you say clearly when you are unsure, instead of covering it up?

This is the same skill REAP tests on paper. If you prepared seriously for REAP, the [REAP guide](/guides/ugee/reap) habits of reasoning from first principles carry straight into the interview.

## A six-step framework for unfamiliar problems

You do not need a different method for every problem. One framework covers almost all of them.

1. **Understand:** Restate the problem in your own words. Identify what is given and what is asked.
2. **Clarify:** Ask about anything ambiguous. "Can the frog jump backwards?" "Is the coin fair?" Clarifying questions show care, not weakness.
3. **Plan:** Say your approach before you start. "I will try small cases and look for a pattern."
4. **Solve:** Work through it aloud, one step at a time, naming each assumption.
5. **Test:** Check the answer with a limiting case, a second method, units, or a small example.
6. **Explain:** Summarise the answer and the key idea in two sentences.

The step most candidates skip is the fifth. Testing your own answer, before the interviewer does, is one of the clearest signals of mature thinking.

## Thinking aloud without rambling

Thinking aloud is a skill, and it needs practice. The aim is to narrate decisions, not every arithmetic step.

Compare two ways of starting the same problem. "Umm, so, let me see... maybe 6? No, wait..." tells the interviewer nothing. "This looks like counting paths, so I will start with small cases and look for a pattern" tells them your approach in one sentence, and lets them redirect you early if you are heading the wrong way.

Useful phrases to practise until they are natural:

- **To set up:** "Let me make sure I understand. We need..."
- **To state an assumption:** "I will assume there is no friction. If that is wrong, the answer changes in this way..."
- **To change approach:** "This is getting messy. Let me try a simpler case first."
- **To check:** "Let me verify this a different way."

## Estimation questions

Estimation questions test whether you can build a reasonable answer from rough, stated assumptions. There is no single correct number. What is judged is the structure.

**Practice question:** Estimate how many times your heart beats in a year.

A good answer sounds like this. "A resting heart rate is roughly 70 beats per minute; I will use that and ignore exercise and sleep. There are 60 × 24 × 365 = 525,600 minutes in a year. So about 70 × 525,600 ≈ 3.7 × 10⁷, around 37 million beats. If my heart rate were higher during exercise, the true number would be a bit more, so I would say somewhere around 35 to 40 million."

Notice the pattern: state each assumption, use round numbers, calculate, then comment on which way the error goes. That last sentence is what turns a calculation into reasoning.

## When you are stuck

Getting stuck in an interview is normal, and interviewers expect it. What matters is what you do next.

- **State what you have established:** "So far I know the answer must be even, because..." This keeps the conversation moving and often reveals the next step.
- **Try a simpler case:** Replace 7 with 3, or a general triangle with an equilateral one.
- **Break the problem down:** Split it into parts you can solve separately.
- **Check your assumptions:** Re-read the problem. Many dead ends come from a misread condition.
- **Ask a meaningful question:** Not "what is the answer?" but "is it fair to assume the jumps are independent?"

## Worked example: reasoning through a puzzle

Here is an original puzzle, worked the way you would speak it in an interview.

**Puzzle:** A frog sits at step 0 of a staircase. Each jump takes it forward by 1 step or by 2 steps. Step 4 is broken, so the frog must never land on it. In how many different ways can the frog reach step 7?

**Understand and clarify:** "So a 'way' is a sequence of jumps, and order matters: 1 then 2 is different from 2 then 1. The frog can jump over step 4, just not land on it. Can it go past 7 and come back? I will assume not, so it must land exactly on 7."

**Plan:** "Let me first ignore the broken step and count small cases."

**Solve:** "Let f(n) be the number of ways to reach step n. To land on step n, the last jump came from step n − 1 or step n − 2, so f(n) = f(n − 1) + f(n − 2). With f(0) = 1 and f(1) = 1, this gives f(2) = 2 and f(3) = 3."

"Now the broken step. The frog cannot land on 4, so f(4) = 0. Then f(5) = f(4) + f(3) = 0 + 3 = 3, f(6) = f(5) + f(4) = 3 + 0 = 3, and f(7) = f(6) + f(5) = 3 + 3 = 6."

**Test with a second method:** "Every valid path must get past step 4 without landing on it. The only way is a 2-jump from step 3 to step 5. So every path is: some way to reach 3, then the jump 3 to 5, then some way from 5 to 7. There are 3 ways to reach 3 and 2 ways to go from 5 to 7 (1 + 1, or 2). That gives 3 × 2 = 6. Both methods agree."

**Explain:** "The answer is 6. The key idea is that the broken step forces the jump from 3 to 5, so the count splits into two independent parts."

**Likely follow-ups to expect:** Without the broken step, the answer is 21, the Fibonacci numbers. If steps 4 and 5 were both broken, the answer would be 0, since the frog cannot cross two consecutive broken steps with jumps of at most 2. Being able to reach these quickly shows you understood the structure, not just the arithmetic.

> **Key takeaway:** The interviewer judges your approach as much as your answer. Clarify, state your plan, think aloud, and always check your answer with a second method or a simple case before you announce it.

[[cta:interview]]

For more practice problems by category, see our [UGEE interview questions guide](/interview/ugee-interview-questions), and for chains of follow-ups on core concepts, see [technical interview questions](/interview/technical-questions).

## Frequently asked questions

### What if I cannot solve the problem in the UGEE interview?

Make your partial progress visible. Explain what you have established, try a simpler case, and say where you are stuck. Interviewers often give hints, and a clear partial approach usually counts for more than a silent attempt.

### Is it okay to ask the interviewer questions during a problem?

Yes. Clarifying questions about assumptions or conditions show careful thinking. Avoid asking for the answer itself, but asking whether an assumption is reasonable is good practice.

### How do I practise thinking aloud?

Solve problems out loud alone, recording yourself if possible, then listen back for long silences and unexplained jumps. Then practise with a friend who interrupts with "why?". A [mock interview](/interview/mock-interview) puts it all together under realistic pressure.

### Should I aim for speed in interview problems?

No. Steady, clear reasoning matters more than speed. A short pause to plan is better than rushing into a wrong approach.
