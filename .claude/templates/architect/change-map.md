# change-map.md format

````markdown
## Change Map

### <flow name> — before → after

```mermaid
flowchart TD
    A[caller] --> B[existing step]
    B --> C[new step]:::new
    classDef new fill:#2e7d32,color:#fff
    classDef changed fill:#f9a825,color:#000
    classDef removed fill:#c62828,color:#fff,stroke-dasharray:4
```

### Legend
🟩 new · 🟨 changed · 🟥 removed (dashed)

### Notes
<one or two lines: what the diagram shows; call out any node that changes behaviour>
````
