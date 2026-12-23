/** Facts only the operator knows. NEXT_PUBLIC_ values are fixed when the app is built, so each is named in full. */
export const OPERATOR = {
  name: process.env.NEXT_PUBLIC_LEGAL_ENTITY?.trim() || null,
  address: process.env.NEXT_PUBLIC_LEGAL_ADDRESS?.trim() || null,
  email: process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || null,
  law: process.env.NEXT_PUBLIC_GOVERNING_LAW?.trim() || null,
};

/** The operator's answer, or a plain statement that they haven't given one. */
export const Fact = ({ value, missing }: { value: string | null; missing: string }) => (value ? <>{value}</> : <strong className="font-medium text-foreground">{missing}</strong>);

export const Operator = () => (
  <ul>
    <li>Operator: <Fact value={OPERATOR.name} missing="not stated. The operator of this site has not entered its legal name." /></li>
    <li>Address: <Fact value={OPERATOR.address} missing="not stated. The operator of this site has not entered an address." /></li>
    <li>Contact: {OPERATOR.email ? <a href={`mailto:${OPERATOR.email}`} className="text-foreground underline underline-offset-4">{OPERATOR.email}</a> : <Fact value={null} missing="not stated. The operator of this site has not entered a contact address." />}</li>
  </ul>
);

export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: { title: string; body: React.ReactNode }[] }) {
  return (
    <article className="mx-auto max-w-3xl px-5 py-20">
      <h1 className="text-[36px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
      <p className="mt-3 text-[13px] text-muted-foreground">Last updated <time dateTime="2026-12-23">23 December 2026</time></p>
      <p className="mt-6 text-[16px] leading-relaxed text-muted-foreground">{intro}</p>
      {sections.map(s => (
        <section key={s.title} className="mt-10">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em]">{s.title}</h2>
          <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted-foreground [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">{s.body}</div>
        </section>
      ))}
    </article>
  );
}
