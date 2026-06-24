# Microservices Demo — user-service + payment-service

Two real microservices that **talk to each other**, so you can SEE env vars,
Docker, and Kubernetes all working together.

- **user-service** — owns user data. Endpoint: `GET /users/:id`
- **payment-service** — when you pay, it CALLS user-service, then "charges" the user.
  Endpoint: `GET /pay/:userId`

```
microservices-demo/
├── user-service/        ← its own folder (deploys to its own instance)
│   ├── app.js
│   ├── Dockerfile
│   ├── .env.example
│   └── k8s/  (configmap.yaml, deployment.yaml, service.yaml)
├── payment-service/     ← separate folder (separate instance)
│   ├── app.js  (calls user-service)
│   ├── Dockerfile
│   ├── .env.example
│   └── k8s/  (configmap.yaml, deployment.yaml, service.yaml)
├── docker-compose.yml   ← run BOTH together locally
└── README.md
```

Each service prints which **pod** served the request, so when you scale you can
SEE load-balancing and cross-service calls.

---

# PART 1 — Run with plain Node (understand the basics)

```bash
# terminal 1
cd user-service
cp .env.example .env
npm run dev          # → user-service on 4001

# terminal 2
cd payment-service
cp .env.example .env
npm run dev          # → payment-service on 4004, USER_URL=http://localhost:4001
```

Test:
```bash
curl http://localhost:4001/users/1      # user-service answers
curl http://localhost:4004/pay/1        # payment calls user, returns combined result
```
👉 `USER_URL=http://localhost:4001` because payment runs on your machine.

---

# PART 2 — Run with Docker Compose (both in containers)

```bash
docker compose up --build
curl http://localhost:4004/pay/1
```
👉 Now `USER_URL=http://user-service:4001` (set in compose) — **service name**,
because both run inside Docker's network. Same code, different env value.

Stop: `docker compose down`

---

# PART 3 — Run on Kubernetes 🚀

> Recommended for a low-end laptop: do this on **https://killercoda.com/playgrounds/scenario/kubernetes**
> (free real cluster in the browser, no install). Or locally with kind/minikube/k3d.

## Step 1 — build the two images
```bash
cd user-service    && docker build -t user-service:1.0.0 .    && cd ..
cd payment-service && docker build -t payment-service:1.0.0 . && cd ..
```

## Step 2 — load images into the cluster (local clusters only)
```bash
# kind:
kind load docker-image user-service:1.0.0
kind load docker-image payment-service:1.0.0
# minikube:  minikube image load user-service:1.0.0   (and payment)
# k3d:       k3d image import user-service:1.0.0       (and payment)
```

## Step 3 — apply the manifests
```bash
kubectl apply -f user-service/k8s/
kubectl apply -f payment-service/k8s/   # this folder now includes secret.yaml too
```
This creates, for payment-service: a ConfigMap (normal env), a **Secret** (JWT_SECRET),
a Deployment, and a Service.

## Step 4 — watch it come up
```bash
kubectl get pods         # wait until all show Running (2 user + 2 payment)
kubectl get services     # see user-service (ClusterIP) + payment-service (NodePort)
```

## Step 5 — call it
```bash
kubectl get nodes -o wide        # find the node IP
curl http://<node-ip>:30040/pay/1
```
You'll see something like:
```json
{
  "servedByPod": "payment-service-xxxx",     ← which payment pod handled it
  "message": "Payment done for Sreehari",
  "chargedEmail": "sree@example.com",
  "userServedByPod": "user-service-yyyy",    ← which user pod answered
  "jwtSecretLoaded": "myS***me (length: 27)" ← proof the SECRET loaded (masked)
}
```
Run it several times → **both pod names change** = load-balancing across pods,
AND payment successfully reached user-service by its Service name. 🎯

---

# Every Kubernetes line explained

## ConfigMap (env values)
```yaml
apiVersion: v1          # API version for this kind of object
kind: ConfigMap         # object type: a bag of non-secret env values
metadata:
  name: user-config     # the name the Deployment will reference
data:                   # the key/value pairs (become env vars in the pod)
  PORT: "4001"
  SERVICE_NAME: "user-service"
```
**Why:** keeps config OUT of the image, so the same image runs anywhere with
different values. (Passwords would go in a `Secret` instead of a ConfigMap.)

## Deployment (runs the image, keeps N copies alive)
```yaml
apiVersion: apps/v1     # Deployments are in the apps/v1 API group
kind: Deployment        # object type: manages a set of identical pods
metadata:
  name: user-service    # name of this deployment
spec:                   # the DESIRED state K8s keeps true
  replicas: 2           # how many copies (pods) to run
  selector:
    matchLabels:
      app: user-service # this deployment owns pods with this label
  template:             # blueprint used to create each pod
    metadata:
      labels:
        app: user-service   # label put on each pod (MUST match selector + Service)
    spec:
      containers:
        - name: user-service
          image: user-service:1.0.0      # the image to run
          imagePullPolicy: IfNotPresent  # prefer local image (for kind/minikube)
          ports:
            - containerPort: 4001        # port the app listens on
          envFrom:
            - configMapRef:
                name: user-config        # inject all ConfigMap keys as env vars
          readinessProbe:                # "is the pod ready for traffic?"
            httpGet: { path: /health, port: 4001 }
          livenessProbe:                 # "is the pod still alive?" fail → restart it
            httpGet: { path: /health, port: 4001 }
```
**Key ideas:**
- `replicas` = scaling. Change to 5 → 5 pods.
- `selector` ↔ `template.labels` must match, or the deployment can't find its pods.
- `livenessProbe` = self-healing. Crash → K8s restarts automatically.

## Secret (sensitive env values)
```yaml
apiVersion: v1
kind: Secret            # object type: like a ConfigMap but for SENSITIVE values
metadata:
  name: payment-secret
type: Opaque            # generic key/value secret (the normal type)
stringData:            # write values in plain text; K8s stores them encoded/encrypted
  JWT_SECRET: "mySuperSecretJwtKey_change_me"
```
**ConfigMap vs Secret — the ONLY difference:**
| | ConfigMap | Secret |
|---|---|---|
| holds | PORT, URLs, flags | JWT keys, passwords, API keys |
| sensitive? | no | yes |
| protected? | no | yes (encoded/encrypted, access-controlled) |

Your `.env` file has BOTH kinds mixed. Kubernetes splits them:
**normal half → ConfigMap, secret half → Secret.** The Deployment loads both:
```yaml
envFrom:
  - configMapRef: { name: payment-config }   # PORT, USER_URL
  - secretRef:    { name: payment-secret }   # JWT_SECRET
```
The app reads both the same way (`process.env.JWT_SECRET`) — it can't tell which
file a value came from.

## Service (stable address + load balancer)
```yaml
apiVersion: v1
kind: Service           # object type: one fixed address for a group of pods
metadata:
  name: user-service    # THIS name becomes the DNS hostname (http://user-service:4001)
spec:
  type: ClusterIP       # internal-only (ClusterIP) vs external (NodePort/LoadBalancer)
  selector:
    app: user-service   # forward traffic to pods with this label
  ports:
    - port: 4001        # port the Service exposes
      targetPort: 4001  # container port it forwards to
```
**Why it exists:** pods die and get new IPs constantly. The Service gives a
**permanent name + IP** and load-balances across whatever pods are alive.
That's why payment can always reach `http://user-service:4001`.

**ClusterIP vs NodePort:**
- `user-service` = **ClusterIP** → only reachable inside the cluster (only payment needs it).
- `payment-service` = **NodePort** → also reachable from outside (so YOU can curl it).

---

# PART 4 — Ingress (one front door for all services)

Instead of ugly NodePort URLs (`<node-ip>:30040`), Ingress gives ONE entry point
that routes by URL path:  `/users → user-service`, `/pay → payment-service`.

## Step 1 — enable the Ingress Controller (one-time)
The Ingress YAML is just *rules*; a controller enforces them.
```bash
# minikube:
minikube addons enable ingress
# kind: install nginx ingress (see kind docs)
# killercoda: the nginx ingress controller is usually already available
```

## Step 2 — make services internal (best practice with Ingress)
With a front door, services don't need NodePort anymore — switch payment-service's
`type: NodePort` back to `type: ClusterIP` (optional; NodePort still works).

## Step 3 — apply the ingress
```bash
kubectl apply -f k8s/ingress.yaml
kubectl get ingress           # shows the ingress + its address
```

## Step 4 — point the domain at the cluster (local only)
Add this line to your hosts file (`C:\Windows\System32\drivers\etc\hosts` on Windows):
```
<ingress-ip>   myapp.local
```
(`<ingress-ip>` comes from `kubectl get ingress`. On minikube use `minikube ip`.)

## Step 5 — call through the front door 🎉
```bash
curl http://myapp.local/users/1     # → routed to user-service
curl http://myapp.local/pay/1       # → routed to payment-service
```
Same domain, different paths, no ugly ports. That's Ingress.

## Every Ingress line explained
```yaml
apiVersion: networking.k8s.io/v1   # API group for Ingress
kind: Ingress                       # object type: the URL router / front door
metadata:
  name: app-ingress
spec:
  ingressClassName: nginx           # which controller enforces these rules
  rules:
    - host: myapp.local             # apply these rules for this domain
      http:
        paths:
          - path: /users            # URLs starting with /users...
            pathType: Prefix        # ...match /users, /users/1, etc.
            backend:
              service:
                name: user-service  # ...go to this Service
                port: { number: 4001 }
          - path: /pay              # URLs starting with /pay...
            pathType: Prefix
            backend:
              service:
                name: payment-service   # ...go to this Service
                port: { number: 4004 }
```

**The 4 networking pieces, zoomed out:**
```
internet → Ingress → Service → Pods
            (URL      (stable   (your
            router)   address)  app)
```

# Useful kubectl commands
```bash
kubectl get pods                     # list pods + status
kubectl get all                      # everything at once
kubectl logs <pod>                   # view a pod's logs (like docker logs)
kubectl describe pod <pod>           # detailed events — best for debugging failures
kubectl exec -it <pod> -- sh         # shell into a pod (like docker exec)
kubectl scale deployment user-service --replicas=4   # scale on the fly
kubectl rollout restart deployment payment-service   # restart (e.g. after config change)
kubectl delete -f user-service/k8s/ -f payment-service/k8s/   # clean up
```

# Experiments that make it click
1. `kubectl scale deployment payment-service --replicas=5` then curl repeatedly → pod name changes.
2. `kubectl delete pod <a-payment-pod>` → watch K8s recreate it (self-healing).
3. Edit `payment-service/k8s/configmap.yaml`, re-apply, `kubectl rollout restart deployment payment-service` → new env, same image.

# Map: Docker Compose ➜ Kubernetes
| Compose | Kubernetes |
|---|---|
| a service block | Deployment + Service |
| `image:` / `build:` | `image:` in the Deployment |
| `environment:` | ConfigMap (or Secret) |
| `ports:` | Service (`port`/`targetPort`/`nodePort`) |
| service-name networking | Service name as DNS hostname |
| `docker compose up` | `kubectl apply -f` |
