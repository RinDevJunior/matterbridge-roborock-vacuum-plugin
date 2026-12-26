## Change Map

### Building and writing device data — before → after

```mermaid
flowchart TD
    W[Vacuum and cloud data] --> T[Codes typed as enum or number]:::changed
    T --> B[Build structs with Matter constructors]:::changed
    B --> U[updateAttribute: matter.js copies values]
    B --> D[skipArea direct state write]
    D --> C[structuredClone before write]:::new
    C --> S[Matter state]
    U --> S
    B --> R[Command responses and events]
    classDef new fill:#2e7d32,color:#fff
    classDef changed fill:#f9a825,color:#000
    classDef removed fill:#c62828,color:#fff,stroke-dasharray:4
```

### Legend
🟩 new · 🟨 changed · 🟥 removed (dashed)

### Notes
Values are unchanged. The only behaviour-sensitive node is the copy before the direct state write: without it, matter.js would share the object with the plugin and miss later updates.
