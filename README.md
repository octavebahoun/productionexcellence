# Studio de design

Éditeur de canevas pour le CM : bannières, visuels de post, collage et écriture —
avec un garde-fou qui vérifie que la production respecte l'identité **Modernist**.

Le CM travaille librement (canevas ouvert, pas de template verrouillé) ; la conformité
est assurée en aval par la validation, pas en amont par la contrainte.

## État

| Pièce | État |
|---|---|
| Scaffold Next.js 16 + React 19 + TypeScript + Tailwind 4 | en place |
| Design system embarqué dans `ds/` + détection de dérive | **fonctionnel** |
| Extraction des tokens | **fonctionnel** |
| Contrats de marque + validateur | **fonctionnel, 15/15 tests** |
| Templates dérivés des planches | **fonctionnel, 6/6 conformes** |
| Moteur canevas Fabric + éditeur | écrit, non exécuté (dépendances absentes) |
| Server Actions (enregistrer / publier) | écrites, non exécutées |
| Schéma Neon (Drizzle) | écrit, non migré |
| Client R2 + gardes de téléversement | **gardes testées 21/21**, réseau non câblé |
| Couche 2 (revue par modèle) | à faire, désactivée par défaut |

`node_modules` est vide : l'installation des dépendances n'a pas abouti (registre npm
injoignable au moment du montage). Voir « Installation » ci-dessous.

## Installation

```bash
pnpm install
pnpm add fabric @neondatabase/serverless drizzle-orm \
         @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
pnpm add -D drizzle-kit
cp .env.example .env.local   # puis remplir
```

Ni `zod` ni `nanoid` ne sont nécessaires : la garde de forme des documents et la
génération d'identifiants sont écrites sans dépendance, ce qui garde le noyau
testable hors installation.

Le validateur et l'extraction de tokens tournent **sans aucune dépendance** —
Node 24 exécute le TypeScript nativement :

```bash
pnpm ds:sync          # régénère les contrats depuis ds/
pnpm ds:check         # compare ds/ à la source du dépôt du site
pnpm test             # 57 assertions, aucun paquet requis
```

| Suite | Ce qu'elle couvre | |
|---|---|---|
| `test:contracts` | chaque règle attrape sa violation | 15 |
| `test:templates` | les canevas livrés sont conformes | 6 |
| `test:roundtrip` | les règles tiennent sur la sortie réelle de Fabric | 15 |
| `test:guards` | clés d'objet et refus de téléversement | 21 |

La suite `roundtrip` est celle qui compte le plus : Fabric ne sérialise pas ce
qu'on lui donne — il capitalise les types (`Textbox`, `Rect`, `Image`), exprime
la taille par `width`/`scaleX`, et sérialise les filtres en objets. Les règles
sont vérifiées sur cette forme-là, pas sur la forme idéale des templates.

## Architecture

### La chaîne de vérité

```
ds/_ds_manifest.json             copie embarquée — le studio est autonome
        │  pnpm ds:sync
        ▼
src/lib/ds/tokens.generated.ts   31 couleurs, Archivo, radius 0, base 4px
        │                        + DS_FINGERPRINT
        ▼
src/lib/validation/contracts.ts  les règles, dérivées et non recopiées
```

Le design system est **embarqué** dans `ds/` : le studio n'a aucune dépendance
au dépôt du site, ni pour builder, ni pour déployer.

Le prix de cette autonomie est la dérive — la marque évolue dans l'autre dépôt
et le validateur continue de valider contre l'ancienne, silencieusement.
`pnpm ds:check` compare fichier par fichier et sort en code 1 si ça diverge,
en distinguant le cas grave (le manifest a changé, les contrats sont périmés)
du cas bénin (seul le CSS ou le readme bouge). Quand la source est absente —
en CI, sur Vercel — il ne dit rien et sort en 0 : le studio tourne sur sa copie.

Resynchroniser :

```bash
cp -r ../_ds/modernist-*/. ds/ && pnpm ds:sync
```

Le fichier généré ne s'édite jamais à la main. Changer l'accent dans `ds/` puis
relancer `pnpm ds:sync` suffit à ce que le validateur suive — sans quoi il refuserait
la nouvelle couleur de marque sans que personne ne comprenne pourquoi.

### Les règles

Chacune traduit une ligne du `readme.md` de Modernist.

**Bloquantes** — couleur hors tokens, dégradé, coin arrondi, police non-Archivo,
texte non fer à gauche, image non désaturée, filet sous 2px, accent pur en petit corps.

**Avertissements** — position hors de l'échelle de 4px, rotation oblique,
accent couvrant plus de 35 % de la surface.

Deux subtilités qui évitent des faux positifs :

- `--color-divider` est un `color-mix()`, inutilisable comme remplissage canvas :
  il est écarté des 32 tokens couleur, d'où les 31 retenus.
- L'affiche pleine page est une **exception assumée** — le readme dit que le rouge
  y porte la page. Au-delà de 90 % de couverture, la règle de parcimonie se tait.

### Validation en deux couches

1. **Contrats déterministes** — gratuit, instantané, explicable. Tourne pendant
   l'édition, et **refait côté serveur à la publication** : le rapport calculé
   dans le navigateur est un confort d'édition, il n'engage rien. La barrière
   opposable est dans `publishDesign`.
2. **Revue par modèle** — ce que les règles ne voient pas : hiérarchie visuelle,
   débordement, esprit du système. Coûte des tokens API, donc désactivée par défaut
   (`ENABLE_MODEL_REVIEW=false`) et appelée à la publication, pas à chaque frappe.

### Stockage

- **Neon** — documents (JSONB), historique de versions, rapports de validation.
  Chaque design garde un lien vers le `brand_kit` sous lequel il a été validé :
  sans ce versionnement, faire évoluer la marque invaliderait tout l'historique.
- **Cloudflare R2** — images sources, exports, miniatures. Egress gratuit, ce qui
  compte pour un studio qui recharge sans cesse ses visuels. API S3-compatible.
  Téléversement direct navigateur → R2 par URL signée : le binaire ne traverse
  pas le serveur, et le document ne retient qu'une URL au lieu d'un data-URL.

Les deux sont **facultatifs pour éditer**. Sans base, l'édition et l'export
fonctionnent, seuls « Enregistrer » et « Publier » signalent l'indisponibilité.
Sans R2, l'image est intégrée en data-URL et le studio le dit.

#### Mise en route de Neon

```bash
cp .env.example .env.local     # renseigner DATABASE_URL
pnpm db:push                   # crée les 6 tables
```

`pnpm db:generate` écrit le SQL dans `drizzle/` sans toucher à la base.

#### Mise en route de R2

Créer un bucket, puis un jeton API avec la permission **Object Read & Write**,
et renseigner `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
`R2_BUCKET`.

**La règle CORS n'est pas optionnelle.** Le canevas lit les pixels des images
pour produire le PNG ; une image servie sans en-tête CORS « contamine » le
canevas et le navigateur refuse alors tout export. Dans *R2 > le bucket >
Settings > CORS policy* :

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000", "https://votre-domaine"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Sans elle, l'import fonctionne mais l'export échoue — le studio affiche alors
un message qui renvoie ici plutôt qu'une `SecurityError` brute.

## Formats

| Id | Dimensions |
|---|---|
| `post-square` | 1080 × 1080 |
| `post-portrait` | 1080 × 1350 |
| `story` | 1080 × 1920 |
| `banner-linkedin` | 1128 × 191 |
| `avatar` | 400 × 400 |

Repris des planches `posts.html` et `bannières.html` du dépôt parent.

## Dépôt

Ce dossier est ignoré par le dépôt du site (entrée `studio/` dans son `.gitignore`)
et destiné à son propre dépôt Git — le site parent est du HTML statique servi tel
quel par Vercel, un build Next n'y a pas sa place.

Le design system est embarqué dans `ds/`, donc ce dossier est complet et
autonome — `git init` et il part tel quel.
