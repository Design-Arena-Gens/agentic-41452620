"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import clsx from "classnames";

type Sex = "masculino" | "feminino" | "outro" | "nao-informado";
type ActivityLevel = "sedentario" | "leve" | "moderado" | "alto" | "nao-informado";

type Profile = {
  idade?: number;
  sexo: Sex;
  alturaCm?: number;
  pesoKg?: number;
  objetivo?: string;
  prazo?: string;
  atividade: ActivityLevel;
  rotina?: string;
  preferencias?: string;
  limitacoes?: string;
  equipamentos?: string;
  tempoDisponivel?: string;
  condicoes?: string;
  medicacoes?: string;
  completo: boolean;
};

type Message = {
  id: string;
  role: "agente" | "usuario";
  content: string;
  createdAt: string;
};

type CheckinEntry = {
  id: string;
  date: string;
  pesoKg?: number;
  sonoHoras?: number;
  fomeNivel?: number;
  passos?: number;
  humor?: string;
  nota?: string;
};

type MealEntry = {
  id: string;
  date: string;
  descricao: string;
  estimativa?: string;
};

type StoredState = {
  profile: Profile;
  onboardingStage: number;
  messages: Message[];
  checkins: CheckinEntry[];
  meals: MealEntry[];
};

const STORAGE_KEY = "agentic-41452620-state";

const ONBOARDING_STEPS: {
  id: string;
  required: (keyof Profile)[];
  questions: string[];
}[] = [
  {
    id: "basics",
    required: ["idade", "sexo", "alturaCm", "pesoKg"],
    questions: [
      "Qual sua idade?",
      "Sexo (masculino, feminino, outro ou prefiro não dizer)?",
      "Informe altura e peso atual (ex.: 165 cm e 72 kg)."
    ]
  },
  {
    id: "objetivo",
    required: ["objetivo"],
    questions: ["Qual seu objetivo principal (ex.: perder 5 kg) e prazo desejado, se houver?"]
  },
  {
    id: "atividade",
    required: ["atividade", "rotina"],
    questions: [
      "Como descreve seu nível de atividade? (sedentário, leve, moderado ou alto)",
      "Conte um pouco da sua rotina diária."
    ]
  },
  {
    id: "preferencias",
    required: ["preferencias"],
    questions: ["Tem preferências ou restrições alimentares, alergias ou alimentos que evita?"]
  },
  {
    id: "limitacoes",
    required: ["limitacoes", "equipamentos", "tempoDisponivel"],
    questions: [
      "Alguma limitação física ou lesão atual?",
      "Tem acesso a academia ou equipamentos?",
      "Quanto tempo consegue dedicar por dia?"
    ]
  },
  {
    id: "saude",
    required: ["condicoes", "medicacoes"],
    questions: [
      "Condições médicas relevantes ou acompanhamento profissional?",
      "Usa alguma medicação que impacte peso ou energia?"
    ]
  }
];

const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentario: 1.2,
  leve: 1.375,
  moderado: 1.55,
  alto: 1.725,
  "nao-informado": 1.3
};

const formatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short"
});

const dayFormatter = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

function nowISO() {
  return new Date().toISOString();
}

function formatTimestamp(iso: string) {
  const date = new Date(iso);
  return formatter.format(date);
}

function shortDate(iso: string) {
  const d = new Date(iso);
  return d.toISOString().slice(0, 10);
}

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function toNumber(value: string) {
  const normalized = value.replace(",", ".").replace(/[^0-9.]/g, "");
  if (!normalized) return undefined;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clamp(value: number | undefined, min: number, max: number) {
  if (value === undefined) return undefined;
  return Math.min(Math.max(value, min), max);
}

function calculateTDEE(profile: Profile) {
  if (!profile.idade || !profile.pesoKg || !profile.alturaCm) return undefined;
  const weight = profile.pesoKg;
  const height = profile.alturaCm;
  const age = profile.idade;
  let sexOffset = -78;
  if (profile.sexo === "masculino") sexOffset = 5;
  if (profile.sexo === "feminino") sexOffset = -161;
  if (profile.sexo === "outro") sexOffset = -78;
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexOffset;
  const activityFactor = ACTIVITY_FACTORS[profile.atividade] ?? 1.3;
  return Math.round(bmr * activityFactor);
}

function recommendDeficit(tdee: number | undefined) {
  if (!tdee) return undefined;
  const lower = Math.max(1200, Math.round(tdee - 400));
  const upper = Math.max(1150, Math.round(tdee - 250));
  return {
    energia: [lower, upper],
    deficit: [tdee - lower, tdee - upper]
  };
}

function proteinRange(profile: Profile) {
  if (!profile.pesoKg) return undefined;
  const base = profile.pesoKg * 1.6;
  const upper = profile.pesoKg * 2.0;
  return [Math.round(base), Math.round(upper)];
}

function hydrateChecklist(profile: Profile) {
  const items = [
    "Beba ~35 ml/kg de água por dia.",
    "Durma 7-9h sempre que possível.",
    "Meta de passos inicial: 7.000-9.000/dia (ajustamos depois).",
    "Inclua fibras em 2-3 refeições (legumes, frutas, integrais)."
  ];
  if (profile.limitacoes && profile.limitacoes.toLowerCase().includes("joelho")) {
    items.push("Evite impacto alto; priorize treinos de baixo impacto e fortalecimento.");
  }
  return items;
}

const WEEKLY_MEAL_SUGGESTIONS = [
  {
    cafe: "Ovos mexidos + pão integral + fruta cítrica",
    almoco: "Prato 50% vegetais, 25% proteína magra, 25% carbo complexo",
    lanche: "Iogurte natural + granola sem açúcar + fruta",
    jantar: "Sopa de legumes + peito de frango desfiado + azeite"
  },
  {
    cafe: "Overnight oats com chia e frutas vermelhas",
    almoco: "Bowl com arroz integral, feijão, carne magra, salada colorida",
    lanche: "Mix de castanhas + fruta da estação",
    jantar: "Omelete com espinafre, tomate e ricota + salada"
  },
  {
    cafe: "Vitamina de banana com whey/aveia + torrada integral com pasta de amendoim",
    almoco: "Macarrão integral com molho de tomate e atum + salada verde",
    lanche: "Homus + palitos de cenoura e pepino",
    jantar: "Quinoa com grão-de-bico, abobrinha grelhada e queijo branco"
  }
];

const TRAINING_TEMPLATES = [
  "Caminhada moderada 35 min + alongamento 10 min.",
  "Treino força em casa: agachamento, apoio, remada elástica, 3x12 cada.",
  "HIIT baixo impacto 20 min (30\" esforço / 30\" leve) + core 10 min.",
  "Bike ou elíptico 40 min ritmo conversável.",
  "Yoga ou mobilidade guiada 25 min + caminhada curta 15 min."
];

function buildWeeklyPlan(profile: Profile) {
  const days = Array.from({ length: 7 }).map((_, index) => {
    const dayName = dayFormatter.format(new Date(Date.now() + index * 86400000));
    const meal = WEEKLY_MEAL_SUGGESTIONS[index % WEEKLY_MEAL_SUGGESTIONS.length];
    const treino = TRAINING_TEMPLATES[index % TRAINING_TEMPLATES.length];
    const habito =
      index % 3 === 0
        ? "Registrar sono e fome ao acordar."
        : index % 3 === 1
        ? "Preparar lanches proteicos para o dia seguinte."
        : "Pausa ativa de 5 min a cada 2h sentado.";
    return `- ${capitalize(dayName)}:\n  • Refeições: ${meal.cafe}; almoço ${meal.almoco}; lanche ${meal.lanche}; jantar ${meal.jantar}.\n  • Treino/Hábito: ${treino} + ${habito}`;
  });
  return [
    "- Plano semanal proposto:",
    ...days,
    "- Ajuste conforme preferências e energia; revisamos no próximo relatório.",
    "Quer que gere a lista de compras baseada nisso?"
  ].join("\n");
}

function generateShoppingList() {
  return [
    "- Proteínas: peito de frango, atum, ovos, iogurte natural, queijo branco.",
    "- Carboidratos: arroz integral, macarrão integral, aveia, pão integral, tapioca.",
    "- Leguminosas: feijão, grão-de-bico, lentilha, homus pronto ou para preparar.",
    "- Verduras/Legumes: folha verde, tomate, abobrinha, cenoura, pepino, brócolis.",
    "- Frutas: banana, frutas cítricas, frutas vermelhas congeladas.",
    "- Gorduras boas: azeite, castanhas, pasta de amendoim.",
    "- Extras: chia, granola sem açúcar, temperos, chá, água com gás.",
    "Quer revisar metas ou prefere registrar algo agora?"
  ].join("\n");
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function parseKeyValuePairs(input: string) {
  const pairs: Record<string, string> = {};
  const regex = /([a-zA-Zçáéíóúõâêôã]+)\s*=\s*([^\s]+)/g;
  let match;
  while ((match = regex.exec(input))) {
    pairs[normalize(match[1])] = match[2];
  }
  return pairs;
}

function average(values: number[]) {
  if (!values.length) return undefined;
  const sum = values.reduce((acc, val) => acc + val, 0);
  return sum / values.length;
}

function formatAgentChecklist(lines: string[], closing?: string) {
  const body = lines.map((line) => `- ${line}`);
  if (closing) {
    body.push(closing);
  }
  return body.join("\n");
}

export default function Home() {
  const [stateLoaded, setStateLoaded] = useState(false);
  const [profile, setProfile] = useState<Profile>({
    sexo: "nao-informado",
    atividade: "nao-informado",
    completo: false
  });
  const [onboardingStage, setOnboardingStage] = useState(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [checkins, setCheckins] = useState<CheckinEntry[]>([]);
  const [meals, setMeals] = useState<MealEntry[]>([]);
  const [inputValue, setInputValue] = useState("");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoredState;
        setProfile(parsed.profile);
        setOnboardingStage(parsed.onboardingStage ?? 0);
        setMessages(parsed.messages ?? []);
        setCheckins(parsed.checkins ?? []);
        setMeals(parsed.meals ?? []);
      } catch {
        // ignore corrupted state
      }
    }
    setStateLoaded(true);
  }, []);

  useEffect(() => {
    if (!stateLoaded) return;
    const payload: StoredState = {
      profile,
      onboardingStage,
      messages,
      checkins,
      meals
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [profile, onboardingStage, messages, checkins, meals, stateLoaded]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!stateLoaded) return;
    if (messages.length === 0) {
      const initialUserMessage =
        "Quero emagrecer. Vamos começar meu cadastro e definir metas iniciais. Me faça as perguntas essenciais em blocos curtos e me dê duas opções de estratégia: com contagem de calorias e sem contagem.";
      const message: Message = {
        id: crypto.randomUUID(),
        role: "usuario",
        content: initialUserMessage,
        createdAt: nowISO()
      };
      setMessages([message]);
      setTimeout(() => {
        processAgentResponse(initialUserMessage);
      }, 0);
    } else if (profile.completo && onboardingStage < ONBOARDING_STEPS.length) {
      setOnboardingStage(ONBOARDING_STEPS.length);
    }
  }, [stateLoaded, messages.length]);

  const resumeSummary = useMemo(() => {
    if (!checkins.length) return undefined;
    const last = checkins.at(-1)!;
    const avgPeso = average(
      checkins
        .filter((item) => item.pesoKg !== undefined)
        .map((item) => item.pesoKg!) ?? []
    );
    return {
      lastPeso: last.pesoKg,
      avgPeso,
      ultimoDia: formatTimestamp(last.date)
    };
  }, [checkins]);

  function pushMessage(role: "agente" | "usuario", content: string) {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role,
        content,
        createdAt: nowISO()
      }
    ]);
  }

  function nextQuestions(stage: number) {
    if (stage >= ONBOARDING_STEPS.length) return undefined;
    const step = ONBOARDING_STEPS[stage];
    return step.questions;
  }

  function missingFields(profileDraft: Profile, stage: number) {
    if (stage >= ONBOARDING_STEPS.length) return [];
    return ONBOARDING_STEPS[stage].required.filter((field) => {
      const value = profileDraft[field];
      if (typeof value === "string") {
        return value.trim().length === 0;
      }
      return value === undefined || value === null;
    });
  }

  function processAgentResponse(rawInput: string) {
    if (!profile.completo) {
      handleOnboardingResponse(rawInput);
      return;
    }
    handleCommandOrConversation(rawInput);
  }

  function handleOnboardingResponse(rawInput: string) {
    const updated = { ...profile };
    const cleaned = normalize(rawInput);
    const raw = rawInput;

    if (onboardingStage === 0) {
      const ageMatch = raw.match(/(\d{2,3})\s*(anos|idade)?/i);
      if (ageMatch) {
        const candidate = Number.parseInt(ageMatch[1], 10);
        if (candidate >= 10 && candidate <= 90) {
          updated.idade = candidate;
        }
      }
      if (cleaned.includes("mascul")) updated.sexo = "masculino";
      else if (cleaned.includes("fem") || cleaned.includes("mulher")) updated.sexo = "feminino";
      else if (cleaned.includes("outro")) updated.sexo = "outro";
      else if (cleaned.includes("prefiro") && cleaned.includes("nao")) updated.sexo = "nao-informado";

      const heightMatch = raw.match(/(\d+[,.]?\d*)\s*(cm|cent|m)\b/iu);
      if (heightMatch) {
        const value = toNumber(heightMatch[1]);
        if (value) {
          if (heightMatch[2].toLowerCase().startsWith("m")) {
            updated.alturaCm = Math.round(value * 100);
          } else {
            updated.alturaCm = Math.round(value);
          }
        }
      } else {
        const numbers = Array.from(raw.matchAll(/(\d+[,.]?\d*)/g)).map((match) => toNumber(match[1])!);
        if (!updated.alturaCm && numbers.length >= 2) {
          const maybeHeight = numbers.find((n) => n > 1.3 && n < 2.2);
          if (maybeHeight) updated.alturaCm = Math.round(maybeHeight * 100);
          const maybeHeightCm = numbers.find((n) => n > 140 && n < 220);
          if (!updated.alturaCm && maybeHeightCm) updated.alturaCm = Math.round(maybeHeightCm);
        }
      }

      const weightMatch = raw.match(/(\d+[,.]?\d*)\s*(kg|quilo|kgs)\b/iu);
      if (weightMatch) {
        const value = toNumber(weightMatch[1]);
        if (value) updated.pesoKg = Math.round(value * 10) / 10;
      } else {
        const numbers = Array.from(raw.matchAll(/(\d+[,.]?\d*)/g)).map((match) => toNumber(match[1])!);
        const weightCandidate = numbers
          .filter((n) => n >= 30 && n <= 250)
          .sort((a, b) => Math.abs(a - (profile.pesoKg ?? 0)) - Math.abs(b - (profile.pesoKg ?? 0)))[0];
        if (weightCandidate) {
          updated.pesoKg = Math.round(weightCandidate * 10) / 10;
        }
      }
    } else if (onboardingStage === 1) {
      updated.objetivo = raw.trim();
      const prazoMatch = raw.match(/\b(ate|em)\s+([0-9]+)\s*(semanas|meses|dias)\b/i);
      if (prazoMatch) {
        updated.prazo = prazoMatch[0];
      }
    } else if (onboardingStage === 2) {
      if (cleaned.includes("sedent")) updated.atividade = "sedentario";
      else if (cleaned.includes("leve")) updated.atividade = "leve";
      else if (cleaned.includes("moderad")) updated.atividade = "moderado";
      else if (cleaned.includes("alto") || cleaned.includes("intenso")) updated.atividade = "alto";
      updated.rotina = raw.trim();
    } else if (onboardingStage === 3) {
      updated.preferencias = raw.trim();
    } else if (onboardingStage === 4) {
      updated.limitacoes = raw.trim();
      const equipMatch = raw.match(/(academia|halter|elastico|nenhum|banquinho|peso corporal)/i);
      if (equipMatch) updated.equipamentos = equipMatch[0];
      const tempoMatch = raw.match(/(\d+[,.]?\d*)\s*(min|hora)/i);
      if (tempoMatch) updated.tempoDisponivel = tempoMatch[0];
    } else if (onboardingStage === 5) {
      updated.condicoes = raw.trim();
      if (raw.length < 4) updated.condicoes = "Sem condições relatadas";
      updated.medicacoes = raw.trim();
      if (raw.toLowerCase().includes("nenhum")) {
        updated.medicacoes = "Nenhuma medicação relevante informada";
      }
    }

    const missing = missingFields(updated, onboardingStage);

    setProfile(updated);

    if (missing.length > 0) {
      const prompts = missing.map((field) => {
        switch (field) {
          case "idade":
            return "Informe sua idade.";
          case "sexo":
            return "Sexo: masculino, feminino, outro ou prefiro não dizer.";
          case "alturaCm":
            return "Altura em cm (ou em metros).";
          case "pesoKg":
            return "Peso atual em kg.";
          case "objetivo":
            return "Objetivo principal e prazo aproximado?";
          case "atividade":
            return "Defina seu nível de atividade (sedentário, leve, moderado, alto).";
          case "rotina":
            return "Conte rapidamente como é sua rotina.";
          case "preferencias":
            return "Tem preferências/restrições alimentares?";
          case "limitacoes":
            return "Alguma limitação física ou lesão atual?";
          case "equipamentos":
            return "Que equipamentos/estrutura você tem?";
          case "tempoDisponivel":
            return "Quanto tempo por dia consegue dedicar?";
          case "condicoes":
            return "Condições médicas relevantes?";
          case "medicacoes":
            return "Usa alguma medicação que queira mencionar?";
          default:
            return `Pode detalhar ${field}?`;
        }
      });
      const response = formatAgentChecklist(
        [
          "Peguei parte dos dados, obrigado.",
          ...prompts.map((text) => `[ ] ${text}`)
        ],
        "Pode responder a esses pontos?"
      );
      pushMessage("agente", response + "\nQuer responder agora?");
      return;
    }

    const nextStage = onboardingStage + 1;
    setOnboardingStage(nextStage);

    if (nextStage >= ONBOARDING_STEPS.length) {
      const completeProfile: Profile = { ...updated, completo: true };
      setProfile(completeProfile);
      sendInitialPlan(completeProfile);
      return;
    }

    const upcomingQuestions = nextQuestions(nextStage);
    if (upcomingQuestions && upcomingQuestions.length > 0) {
      const response = formatAgentChecklist(
        [
          "Ótimo, dados registrados.",
          ...upcomingQuestions.map((question) => `[ ] ${question}`)
        ],
        "Pode me contar?"
      );
      pushMessage("agente", response + "\nQuer seguir agora?");
    } else {
      pushMessage("agente", "Perfeito, seguimos! Quer continuar?");
    }
  }

  function sendInitialPlan(current: Profile) {
    const tdee = calculateTDEE(current);
    const deficit = recommendDeficit(tdee);
    const proteinas = proteinRange(current);
    const hydration = hydrateChecklist(current);
    const needsReferral =
      !current.idade ||
      current.idade < 18 ||
      (current.condicoes && /gravidez|gestante|amamentando|cardiaco|diabete/i.test(current.condicoes));
    const lines: string[] = [
      "Importante: não sou nutricionista/médica; qualquer sintoma grave ou condição especial exige liberação profissional.",
      ...(needsReferral
        ? [
            "Se for menor de idade, estiver grávida/amamentando ou tiver condição clínica relevante, alinhe metas com seu médico/nutricionista antes de seguir."
          ]
        : []),
      tdee
        ? `Estimativa de TDEE: ~${tdee} kcal/dia (cálculo Mifflin-St Jeor com atividade ${current.atividade}).`
        : "Assim que tiver peso, altura e idade, calculo TDEE aproximado.",
      deficit
        ? `Opção A (contagem leve): mantenha entre ${deficit.energia[0]}-${deficit.energia[1]} kcal/dia (déficit ~${deficit.deficit[0]}-${deficit.deficit[1]} kcal).`
        : "Opção A (contagem leve): preciso de dados completos para sugerir calorias.",
      proteinas
        ? `Proteína alvo: ${proteinas[0]}-${proteinas[1]} g/dia (~1,6-2 g/kg).`
        : "Proteína alvo: cerca de 1,6 g/kg; ajustamos quando informar peso.",
      "Opção B (sem contar): 3 refeições equilibradas + 1-2 lanches ricos em proteína; prato: 1/2 vegetais, 1/4 proteína magra, 1/4 carbo complexo.",
      ...hydration
    ];

    const response = formatAgentChecklist(lines, "Quer revisar metas, montar plano semanal ou registrar algo?");
    pushMessage("agente", response + "\nO que prefere agora?");
  }

  function handleCommandOrConversation(rawInput: string) {
    const trimmed = rawInput.trim();
    const normalized = normalize(trimmed);

    if (normalized.startsWith("checkin")) {
      handleCheckin(trimmed);
      return;
    }
    if (normalized.startsWith("refeicao")) {
      handleMeal(trimmed);
      return;
    }
    if (normalized.startsWith("plano semana") || normalized === "plano") {
      const plan = buildWeeklyPlan(profile);
      pushMessage("agente", plan);
      return;
    }
    if (normalized.startsWith("lista compras")) {
      const list = generateShoppingList();
      pushMessage("agente", list);
      return;
    }
    if (normalized.startsWith("relatorio")) {
      handleReport();
      return;
    }
    if (normalized.startsWith("meta")) {
      handleGoals();
      return;
    }
    if (normalized.startsWith("ajuda")) {
      handleHelp();
      return;
    }

    const response = formatAgentChecklist(
      [
        "Anotei.",
        "Se quiser registrar algo específico, use um dos comandos (digite ajuda).",
        "Siga com hábitos consistentes; pequenos ajustes vencem exageros."
      ],
      "Quer pedir um plano semanal, revisar metas ou fazer um checkin?"
    );
    pushMessage("agente", response);
  }

  function handleCheckin(rawInput: string) {
    const pairs = parseKeyValuePairs(rawInput);
    if (Object.keys(pairs).length === 0) {
      pushMessage(
        "agente",
        formatAgentChecklist(
          [
            "Para registrar use: checkin peso=72.3 sono=7.5 fome=4 passos=8500 humor=animada",
            "Campos opcionais: peso, sono (h), fome (0-10), passos, humor, nota=texto"
          ],
          "Quer tentar agora?"
        )
      );
      return;
    }

    const entry: CheckinEntry = {
      id: crypto.randomUUID(),
      date: nowISO()
    };
    if (pairs["peso"]) entry.pesoKg = Math.round((toNumber(pairs["peso"]) ?? 0) * 10) / 10;
    if (pairs["sono"]) entry.sonoHoras = Math.round((toNumber(pairs["sono"]) ?? 0) * 10) / 10;
    if (pairs["fome"]) entry.fomeNivel = Math.round(clamp(Number.parseInt(pairs["fome"], 10), 0, 10) ?? 0);
    if (pairs["passos"]) entry.passos = Math.round(toNumber(pairs["passos"]) ?? 0);
    if (pairs["humor"]) entry.humor = pairs["humor"];
    if (pairs["nota"]) entry.nota = rawInput.slice(rawInput.indexOf("nota=") + 5).trim();

    setCheckins((prev) => [...prev, entry]);
    const lines = [
      `Check-in salvo (${formatTimestamp(entry.date)}).`,
      entry.pesoKg ? `Peso: ${entry.pesoKg} kg.` : "Peso não informado.",
      entry.sonoHoras ? `Sono: ${entry.sonoHoras} h.` : "Sono não informado.",
      entry.passos ? `Passos: ${entry.passos}.` : "Passos não informados.",
      entry.fomeNivel !== undefined ? `Fome: ${entry.fomeNivel}/10.` : "Fome não informada."
    ];
    pushMessage("agente", formatAgentChecklist(lines, "Quer registrar uma refeição ou deixar para depois?"));
  }

  function handleMeal(rawInput: string) {
    const withoutCommand = rawInput.replace(/^refeicao\s*/i, "").trim();
    if (!withoutCommand) {
      pushMessage(
        "agente",
        formatAgentChecklist(
          [
            "Descreva a refeição: refeicao almoço arroz, feijão, frango grelhado, salada.",
            "Se quiser estimativa: acrescente calorias=450 ou macros=carb30g/prot35g/gord12g."
          ],
          "Quer registrar agora?"
        )
      );
      return;
    }
    const pairs = parseKeyValuePairs(withoutCommand);
    const estimativaPart: string[] = [];
    if (pairs["calorias"]) estimativaPart.push(`${pairs["calorias"]} kcal`);
    if (pairs["macros"]) estimativaPart.push(`Macros: ${pairs["macros"]}`);
    const estimativa = estimativaPart.join(" | ") || undefined;

    const entry: MealEntry = {
      id: crypto.randomUUID(),
      date: nowISO(),
      descricao: withoutCommand,
      estimativa
    };
    setMeals((prev) => [...prev, entry]);
    pushMessage(
      "agente",
      formatAgentChecklist(
        [
          "Refeição anotada.",
          estimativa ? `Estimativa registrada: ${estimativa}.` : "Sem estimativa numérica (tudo bem!).",
          "Observe saciedade 2h após e anote no próximo check-in."
        ],
        "Quer gerar lista de compras ou registrar outra refeição?"
      )
    );
  }

  function handleReport() {
    if (!checkins.length) {
      pushMessage(
        "agente",
        formatAgentChecklist(
          [
            "Ainda não tenho check-ins suficientes.",
            "Faça ao menos 3 registros de peso/sono/passos nesta semana."
          ],
          "Quer fazer um checkin agora?"
        )
      );
      return;
    }

    const cutoff = Date.now() - 7 * 86400000;
    const recent = checkins.filter((entry) => new Date(entry.date).getTime() >= cutoff);
    const recentWeights = recent.filter((item) => item.pesoKg !== undefined).map((item) => item.pesoKg!);
    const avgPeso = average(recentWeights);
    const previous = checkins.filter((entry) => new Date(entry.date).getTime() < cutoff);
    const previousWeights = previous.filter((item) => item.pesoKg !== undefined).map((item) => item.pesoKg!);
    const prevAvg = average(previousWeights);
    const delta = avgPeso && prevAvg ? avgPeso - prevAvg : undefined;

    const adherence = recent.length >= 4 ? "Boa frequência de registros." : "Vamos tentar pelo menos 4 check-ins semanais.";
    const adjustment =
      delta !== undefined
        ? delta > -0.1
          ? "Peso médio estável. Se aderência está boa, podemos reduzir 100 kcal/dia ou +1k passos."
          : "Boa tendência de queda. Mantenha por mais uma semana."
        : "Sem dados suficientes para ajustes de calorias.";

    const lines = [
      `Registros nos últimos 7 dias: ${recent.length}. ${adherence}`,
      avgPeso ? `Peso médio atual: ${avgPeso.toFixed(1)} kg.` : "Sem média de peso.",
      delta !== undefined
        ? `Variação vs semana anterior: ${delta.toFixed(1)} kg.`
        : "Sem dados da semana anterior ainda.",
      adjustment,
      "Sono médio: " +
        (average(recent.map((item) => item.sonoHoras ?? 0)?.filter((n) => n > 0) ?? [])?.toFixed(1) ?? "sem registros") +
        " h."
    ];
    pushMessage("agente", formatAgentChecklist(lines, "Quer ajustar metas ou gerar novo plano semanal?"));
  }

  function handleGoals() {
    const tdee = calculateTDEE(profile);
    const deficit = recommendDeficit(tdee);
    const proteinas = proteinRange(profile);
    const lines = [
      tdee
        ? `TDEE estimado: ${tdee} kcal. Déficit leve/moderado: -300 a -500 kcal.`
        : "Para calcular calorias preciso de idade, peso, altura.",
      deficit
        ? `Meta calórica: ${deficit.energia[0]}-${deficit.energia[1]} kcal/dia (ajustamos com base nos check-ins).`
        : "Sem meta numérica; foque em prato equilibrado + proteína em cada refeição.",
      proteinas
        ? `Proteína: ${proteinas[0]}-${proteinas[1]} g/dia. Divida em 3-4 refeições.`
        : "Alerte quando tiver peso para estimar proteína.",
      "Fibras: 25-30 g/dia (legumes, verduras, frutas, integrais).",
      "Passos: 7k-9k/dia ou ajustar conforme rotina.",
      "Sono: meta 7-9h e rotina noturna consistente."
    ];
    pushMessage("agente", formatAgentChecklist(lines, "Quer que eu gere um plano semanal ou registrar um checkin?"));
  }

  function handleHelp() {
    const lines = [
      "`checkin peso=72.3 sono=7 fome=4 passos=8500 humor=ok`",
      "`refeicao almoço arroz, feijão, frango grelhado`",
      "`plano semana` para plano de 7 dias",
      "`lista compras` para lista baseada no plano",
      "`relatorio` para ver tendências da semana",
      "`meta` para revisar metas e macros",
      "`ajuda` para ver estes comandos novamente"
    ];
    pushMessage(
      "agente",
      formatAgentChecklist(
        ["Comandos disponíveis:", ...lines],
        "Quer aplicar algum deles agora?"
      )
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    pushMessage("usuario", trimmed);
    setInputValue("");
    setTimeout(() => {
      processAgentResponse(trimmed);
    }, 10);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 p-4 md:p-8">
      <section className="grid flex-1 gap-6 md:grid-cols-[2fr,1fr]">
        <div className="relative flex max-h-[85vh] flex-col rounded-2xl border border-slate-800 bg-panel/80 backdrop-blur">
          <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <div>
              <h1 className="text-lg font-semibold text-white">Agente de Hábitos • Emagrecimento Sustentável</h1>
              <p className="text-sm text-slate-400">Foco em consistência, segurança e ajustes semanais.</p>
            </div>
            <div className="text-xs text-slate-500">
              {profile.completo ? "Cadastro completo" : `Etapa ${onboardingStage + 1}/${ONBOARDING_STEPS.length}`}
            </div>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <ol className="space-y-4">
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={clsx("flex flex-col gap-1", {
                    "items-end": message.role === "usuario",
                    "items-start": message.role === "agente"
                  })}
                >
                  <span
                    className={clsx(
                      "max-w-full whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm",
                      message.role === "usuario"
                        ? "bg-primary/80 text-white"
                        : "bg-slate-900/80 text-slate-100 border border-slate-800"
                    )}
                  >
                    {message.content}
                  </span>
                  <time className="text-xs text-slate-500">{formatTimestamp(message.createdAt)}</time>
                </li>
              ))}
            </ol>
            <div ref={bottomRef} />
          </div>
          <form onSubmit={handleSubmit} className="border-t border-slate-800 px-5 py-4">
            <div className="flex gap-3">
              <input
                value={inputValue}
                onChange={(event) => setInputValue(event.target.value)}
                placeholder="Digite sua resposta ou um comando (ex.: checkin peso=72.3 sono=7)..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-3 text-sm text-slate-100 outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
              />
              <button
                type="submit"
                className="rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:bg-primary/80"
              >
                Enviar
              </button>
            </div>
          </form>
        </div>
        <aside className="flex max-h-[85vh] flex-col gap-4 rounded-2xl border border-slate-800 bg-panel/60 p-5 backdrop-blur">
          <div>
            <h2 className="text-base font-semibold text-white">Resumo rápido</h2>
            <div className="mt-3 space-y-2 text-sm text-slate-300">
              <p>
                Idade:{" "}
                <span className="font-semibold text-white">
                  {profile.idade ? `${profile.idade} anos` : "a informar"}
                </span>
              </p>
              <p>
                Peso atual:{" "}
                <span className="font-semibold text-white">
                  {profile.pesoKg ? `${profile.pesoKg} kg` : "a informar"}
                </span>
              </p>
              <p>
                Altura:{" "}
                <span className="font-semibold text-white">
                  {profile.alturaCm ? `${profile.alturaCm} cm` : "a informar"}
                </span>
              </p>
              <p>
                Objetivo:{" "}
                <span className="font-semibold text-white">
                  {profile.objetivo ?? "definir"}
                </span>
              </p>
              <p>
                Atividade:{" "}
                <span className="font-semibold text-white">
                  {profile.atividade.replace("nao-informado", "a informar")}
                </span>
              </p>
            </div>
          </div>
          <div className="border-t border-slate-800 pt-4">
            <h3 className="text-sm font-semibold text-white">Tendências</h3>
            <div className="mt-3 space-y-2 text-sm text-slate-300">
              <p>
                Último check-in:{" "}
                <span className="font-semibold text-white">
                  {resumeSummary?.lastPeso ? `${resumeSummary.lastPeso} kg` : "sem dados"}
                </span>
              </p>
              <p>
                Peso médio:{" "}
                <span className="font-semibold text-white">
                  {resumeSummary?.avgPeso ? `${resumeSummary.avgPeso.toFixed(1)} kg` : "sem dados"}
                </span>
              </p>
              <p>
                Atualizado em:{" "}
                <span className="font-semibold text-white">
                  {resumeSummary?.ultimoDia ?? "sem registros"}
                </span>
              </p>
            </div>
          </div>
          <div className="border-t border-slate-800 pt-4">
            <h3 className="text-sm font-semibold text-white">Próximos passos</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-300">
              <li>- Registrar check-in (peso/sono/fome/passos).</li>
              <li>- Planejar refeições da semana.</li>
              <li>- Revisar metas se algo mudou.</li>
            </ul>
          </div>
          <div className="border-t border-slate-800 pt-4 text-xs text-slate-500">
            <p>Sem linguagem punitiva. Ajustamos o sistema, não a sua força de vontade.</p>
            <p className="mt-2">Use comandos para agilizar. Pergunte sempre que precisar.</p>
          </div>
        </aside>
      </section>
    </main>
  );
}
