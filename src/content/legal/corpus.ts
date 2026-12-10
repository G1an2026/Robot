// Corpus jurídico local usado por legal.research. Dispositivos legais verificáveis; precedentes internos marcados DEMO.

export interface LegalSource {
  id: string;
  label: string;
  kind: "lei" | "interno";
  text: string;
  tags: string[];
}

export const LEGAL_CORPUS: LegalSource[] = [
  { id: "cc-421", label: "Código Civil, art. 421", kind: "lei", text: "A liberdade contratual será exercida nos limites da função social do contrato.", tags: ["contratos", "renovação"] },
  { id: "cc-422", label: "Código Civil, art. 422", kind: "lei", text: "Os contratantes são obrigados a guardar, assim na conclusão do contrato, como em sua execução, os princípios de probidade e boa-fé.", tags: ["contratos", "renovação", "prova"] },
  { id: "cc-473", label: "Código Civil, art. 473", kind: "lei", text: "A resilição unilateral, nos casos em que a lei expressa ou implicitamente o permita, opera mediante denúncia notificada à outra parte.", tags: ["contratos", "renovação", "aviso"] },
  { id: "cc-475", label: "Código Civil, art. 475", kind: "lei", text: "A parte lesada pelo inadimplemento pode pedir a resolução do contrato, se não preferir exigir-lhe o cumprimento, cabendo, em qualquer dos casos, indenização por perdas e danos.", tags: ["contratos", "multa"] },
  { id: "cc-206", label: "Código Civil, art. 206, § 3º, V", kind: "lei", text: "Prescreve em três anos a pretensão de reparação civil.", tags: ["cível", "cobrança"] },
  { id: "clt-59", label: "CLT, art. 59", kind: "lei", text: "A duração diária do trabalho poderá ser acrescida de horas extras, em número não excedente de duas, por acordo individual, convenção coletiva ou acordo coletivo de trabalho.", tags: ["trabalhista", "horas extras"] },
  { id: "cf-7-xxix", label: "Constituição Federal, art. 7º, XXIX", kind: "lei", text: "Ação, quanto aos créditos resultantes das relações de trabalho, com prazo prescricional de cinco anos para os trabalhadores urbanos e rurais, até o limite de dois anos após a extinção do contrato de trabalho.", tags: ["trabalhista", "prescrição"] },
  { id: "lgpd-33", label: "LGPD, art. 33", kind: "lei", text: "A transferência internacional de dados pessoais somente é permitida nos casos previstos no artigo, entre eles mediante cláusulas contratuais específicas, cláusulas-padrão contratuais ou normas corporativas globais.", tags: ["LGPD", "transferência"] },
  { id: "lgpd-39", label: "LGPD, art. 39", kind: "lei", text: "O operador deverá realizar o tratamento segundo as instruções fornecidas pelo controlador, que verificará a observância das próprias instruções e das normas sobre a matéria.", tags: ["LGPD", "operador"] },
  { id: "lgpd-46", label: "LGPD, art. 46", kind: "lei", text: "Os agentes de tratamento devem adotar medidas de segurança, técnicas e administrativas aptas a proteger os dados pessoais.", tags: ["LGPD", "segurança"] },
  { id: "int-checklist-v2", label: "Checklist de Renovação v2 (DEMO)", kind: "interno", text: "Forma do aviso com prova de recebimento, prazo proporcional ao porte e multa com teto expresso.", tags: ["contratos", "renovação"] },
  { id: "int-parecer-12-2025", label: "Parecer 12/2025 (DEMO, obsoleto)", kind: "interno", text: "Aceitava o e-mail como forma suficiente de aviso. Substituído pela Checklist de Renovação v2 em novembro de 2026.", tags: ["contratos", "renovação"] },
  { id: "int-tese-email", label: "Tese interna: aviso por e-mail enfraquece a prova (DEMO)", kind: "interno", text: "Combinar e-mail com carta com AR ou protocolo eletrônico.", tags: ["contratos", "prova"] },
];

export function researchCorpus(tags: string[]): LegalSource[] {
  return LEGAL_CORPUS.filter((s) => s.tags.some((t) => tags.includes(t)));
}
