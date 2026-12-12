import Link from "next/link";
import { Logo } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-5 py-24">
      <Logo size="lg" />
      <Heading as="h1" size="xl" className="mt-8">
        Nothing at this address
      </Heading>
      <p className="mt-3 text-ink-soft">The link may be mistyped, or the document may live on a different machine.</p>
      <Link href="/" className="btn btn-go mt-8">
        Go to critiq
      </Link>
    </main>
  );
}
