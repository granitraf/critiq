import { Heading } from "@/features/brand/Type";

export type StepInfo = { id: string; name: string; status: string; done: boolean };

/**
 * The book builder as a path: the steps in a row at the top, each with where
 * it stands, linking down to its part of the page.
 */
export function StepIndex({ steps }: { steps: StepInfo[] }) {
  return (
    <nav aria-label="Steps to your book">
      <ol className="book-steps">
        {steps.map((step, index) => (
          <li key={step.id}>
            <a href={`#${step.id}`} data-done={step.done ? "true" : undefined}>
              <span className="book-steps-n">{index + 1}</span>
              <span className="book-steps-name">{step.name}</span>
              <span className="book-steps-status">{step.status}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** One step of the path: its number, what it is called, and what to do there. */
export function Step({ n, id, title, children }: { n: number; id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="book-step" aria-labelledby={`${id}-heading`}>
      <p className="label">Step {n}</p>
      <Heading id={`${id}-heading`} size="lg" className="mt-1">
        {title}
      </Heading>
      <span className="rule mt-3" aria-hidden />
      {children}
    </section>
  );
}
