import type { JudgmentPlan } from './judgment';
import { exampleEvidence, exampleReadings } from './worked-example';

type Premises = Pick<JudgmentPlan, 'judgment' | 'demonstration' | 'boundaries' | 'workedExample'>;

// Every surface reads the same program results. A worked example is a
// hypothesis, not a citation or proof that a learner did something.
export function lessonBasis(plan?: Premises) {
  if (!plan) return;
  const example = plan.workedExample;
  return {
    decision: plan.judgment,
    illustration: example?.facts ?? plan.demonstration,
    prediction: example?.conclusion,
    tests: plan.boundaries?.map(({ criterion, condition, counterexample }) => ({
      criterion,
      given: condition,
      change: counterexample,
    })),
    values: exampleReadings(example).map(({ label, value }, i) => ({
      number: i + 1,
      label,
      result: value,
      defined: value !== null,
    })),
    experiment: exampleEvidence(example),
  };
}
