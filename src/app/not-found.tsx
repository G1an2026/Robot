import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[80dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="label-section">Endereço não encontrado</p>
      <h1 className="font-serif text-2xl">Este registro não existe ou não está no seu recorte.</h1>
      <p className="text-sm text-muted">Cada assento vê apenas os clientes aos quais está alocado.</p>
      <ButtonLink href="/">Voltar para a conversa</ButtonLink>
    </main>
  );
}
