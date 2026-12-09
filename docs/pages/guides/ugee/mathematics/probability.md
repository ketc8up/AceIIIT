---
title: Probability for UGEE: P&C, Venn Diagrams and Practice | AceIIIT
description: Probability for UGEE: core concepts, Venn diagrams, language-based traps, P&C, the inclusion-exclusion mistake and worked practice problems with full solutions.
eyebrow: UGEE Mathematics
h1: Probability for UGEE: Concepts, Traps and Worked Problems
accent: Worked Problems
sub: Probability was a major focus of UGEE maths in recent papers, as reported. Master the sample space, the exact wording of each question and the inclusion-exclusion principle, and practise on problems where the obvious method overcounts.
parent: Mathematics | /guides/ugee/mathematics
related: Mathematics for UGEE | /guides/ugee/mathematics ; Calculus for UGEE | /guides/ugee/mathematics/calculus ; UGEE REAP Preparation | /guides/ugee/reap ; UGEE Revision Strategy | /prepare/revision-strategy
cta: mock
layout: article
---

## Why probability matters so much in UGEE

Probability shows up across our UGEE maths priorities. Probability and Statistics and Set Theory (Venn diagrams and language-based problems) are Priority 1, and Permutations and Combinations is Priority 2. Based on the 2025 and 2026 paper analyses, Probability, P&C and Algebra received significant attention in SUPR. In REAP, the reported analysis of the 2026 paper counted 12 to 14 maths questions, with considerable emphasis on Probability.

Probability is also where wording decides everything. "At least one", "exactly one" and "given that" each change the sample space, so a single misread word produces a confident wrong answer. Learning to read probability questions precisely is part of the same skill REAP tests everywhere.

The worked problems below are our own, not taken from any UGEE paper. Try each one before reading the solution.

## Core concepts to own

- **Sample space:** list or count every equally likely outcome before anything else. Most errors start with the wrong sample space.
- **Complement:** P(at least one) = 1 - P(none). Whenever you see "at least", consider the complement first.
- **Addition rule:** P(A or B) = P(A) + P(B) - P(A and B). The subtraction is the inclusion-exclusion principle in its simplest form.
- **Conditional probability:** P(A given B) = P(A and B) / P(B). The condition shrinks the sample space to B.
- **Independence:** A and B are independent if P(A and B) = P(A) × P(B). This is not the same as mutually exclusive: two events with non-zero probabilities that cannot happen together are never independent.

## Sets, Venn diagrams and language-based problems

Set theory is Priority 1 because many probability questions are counting questions in disguise. Draw the Venn diagram and fill it from the innermost region outward.

> **Practice problem 1:** In a class of 60 students, 35 are in the physics club, 28 are in the chemistry club and 10 are in both. How many are in neither club, and how many are in exactly one?

Start from the overlap. Physics only: 35 - 10 = 25. Chemistry only: 28 - 10 = 18. At least one club: 25 + 18 + 10 = 53, which matches 35 + 28 - 10. So **7 students** are in neither, and **43** are in exactly one (25 + 18).

> **Practice problem 2:** A family has two children. (a) Given that at least one is a boy, what is the probability that both are boys? (b) Given that the elder child is a boy, what is the probability that both are boys? Assume each child is equally likely to be a boy or a girl, independently.

The sample space is BB, BG, GB, GG, written elder first. (a) "At least one boy" leaves BB, BG, GB, so the probability is **1/3**. (b) "The elder is a boy" leaves BB and BG, so the probability is **1/2**. The two conditions sound alike but remove different outcomes.

> **Practice problem 3:** A fair die is thrown four times. What is the probability of getting at least one six?

Use the complement. P(no six in four throws) = (5/6)⁴ = 625/1296. So P(at least one six) = 1 - 625/1296 = **671/1296**, a little more than one half. Adding 1/6 four times to get 2/3 is wrong, because it counts outcomes with two or more sixes more than once.

## Permutations, combinations and the inclusion-exclusion mistake

P&C is where overcounting does the most damage. The fix is to ask, for every method: could the same arrangement be counted twice?

> **Practice problem 4:** A committee of 3 is chosen from 4 boys and 3 girls. In how many ways can it include at least one girl?

Complement: all committees minus those with no girls, C(7, 3) - C(4, 3) = 35 - 4 = **31**. Check directly: one girl, 3 × C(4, 2) = 18; two girls, C(3, 2) × 4 = 12; three girls, 1. Total 18 + 12 + 1 = 31. The tempting method, "pick one girl first (3 ways), then any 2 of the remaining 6 (15 ways)", gives 45. It overcounts every committee with two or three girls, because each one can be built starting from different girls.

> **Practice problem 5:** Five letters are placed at random into five envelopes, one per envelope, each envelope addressed for one letter. In how many arrangements does at least one letter go into its own envelope, but not all five?

This is the mistake-notebook example from our [revision strategy](/prepare/revision-strategy). A common first attempt: fix one letter in its own envelope (4! = 24 ways for the rest), multiply by 5 letters to get 120, then subtract the one arrangement where all five are correct, giving 119. That is wrong. The events "letter i is correct" overlap, because several letters can be correct at once, so 5 × 4! counts those arrangements several times.

Let Aᵢ be the event that letter i is in its own envelope. By inclusion-exclusion, the number of arrangements with at least one correct letter is:

| Term | Count |
|---|---|
| Sum of n(Aᵢ): one letter fixed | C(5, 1) × 4! = 120 |
| Subtract pairs fixed | C(5, 2) × 3! = 60 |
| Add triples fixed | C(5, 3) × 2! = 20 |
| Subtract four fixed | C(5, 4) × 1! = 5 |
| Add all five fixed | C(5, 5) × 0! = 1 |
| Total | 120 - 60 + 20 - 5 + 1 = 76 |

Check: the number of arrangements with no letter in its own envelope (derangements of 5) is 44, and 120 - 44 = 76. Removing the single arrangement where all five are correct gives **75**. (Exactly four correct is impossible: if four letters are right, the fifth must be too.)

> **Key takeaway:** When events can happen together, adding their counts overcounts. Before you add, ask whether the cases are mutually exclusive. If they are not, use inclusion-exclusion or the complement.

## Conditional probability, Bayes and expected value

> **Practice problem 6:** 1 in 100 chips from a factory is faulty. A tester flags 99% of faulty chips, and also wrongly flags 5% of good chips. A chip is flagged. What is the probability that it is actually faulty?

By Bayes' theorem, P(faulty given flagged) = (0.01 × 0.99) / (0.01 × 0.99 + 0.99 × 0.05) = 0.0099 / (0.0099 + 0.0495) = 0.0099 / 0.0594 = **1/6**. Although the tester is accurate on faulty chips, good chips are so much more common that most flagged chips are good.

> **Practice problem 7:** In SUPR, a correct answer scores +1 and a wrong answer -0.25. The 2026 SUPR paper, as reported, had five options per question. What is the expected score of a blind guess? What if you can confidently eliminate one option, or two?

Blind guess: (1/5)(1) + (4/5)(-0.25) = 0.2 - 0.2 = **0**. Eliminate one option: (1/4)(1) + (3/4)(-0.25) = 0.25 - 0.1875 = **0.0625**. Eliminate two: (1/3)(1) + (2/3)(-0.25) = 1/3 - 1/6 = **1/6**. IIITH applies the same 25% negative marking in both sections, so in any five-option question a blind guess averages zero. Elimination is what makes an attempt worth it on average.

Probability rewards practice on timed, mixed questions. Our [free UGEE mock](MOCK) covers SUPR and REAP with detailed solutions, and its topic analysis shows whether probability is a strength or a gap for you.

[[cta:mock]]

## Common probability mistakes and how to practise

- **Incorrect sample space:** treating outcomes as equally likely when they are not, or forgetting that order matters. Write the sample space out for small cases.
- **Confusing independence with conditional probability:** "given that" changes the sample space. Independence is a property you check, not one you assume.
- **Double counting:** adding overlapping cases, as in problems 4 and 5. Ask whether the cases can happen together.
- **Ignoring complementary events:** "at least one" is almost always easier through "none".

Practise in a progression: concept, worked example, timed question, mixed question, using harder JEE Main and easy-to-medium JEE Advanced problems for REAP level. The [mathematics subject guide](/guides/ugee/mathematics) covers the rest of the priority list.

## Frequently asked questions

### How important is probability for UGEE?

Very. Probability and Statistics and Set Theory are in our Priority 1 list, P&C is in Priority 2, and the 2026 REAP paper, as reported, had 12 to 14 maths questions with considerable emphasis on Probability.

### What is the inclusion-exclusion principle?

It counts the union of overlapping sets by adding individual counts, subtracting pairwise overlaps, adding triple overlaps and so on. For two sets, n(A or B) = n(A) + n(B) - n(A and B). Use it whenever the cases you are counting can occur together.

### Should I guess in UGEE when I am unsure?

With 25% negative marking and five options, a blind guess has an expected score of zero. If you can confidently eliminate at least one option, the expected score of an attempt becomes positive. Elimination, not guessing, is the strategy.
