{{- define "my-home.labels" -}}
app.kubernetes.io/name: my-home
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}
{{- define "my-home.selector" -}}
app.kubernetes.io/name: my-home
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end }}
{{- define "my-home.image" -}}
{{- $image := index .root.Values.images .role -}}
{{- if not $image.digest }}{{ fail (printf "images.%s.digest is required: charts deploy only stamped image digests" .role) }}{{ end -}}
{{ printf "%s@%s" $image.repository $image.digest | quote }}
{{- end }}
{{- define "my-home.render" -}}
{{- with .Values.environment }}{{ if index $.Values.render.enabled . }}true{{ end }}{{ end -}}
{{- end }}
{{- define "my-home.masks" -}}
{{- with .Values.environment }}{{ if index $.Values.masks.enabled . }}true{{ end }}{{ end -}}
{{- end }}
{{- define "my-home.backupJobs" -}}
{{- with .Values.environment }}{{ if and (index $.Values.api.agentHqLive .) (ne . "production") }}true{{ end }}{{ end -}}
{{- end }}
{{- define "my-home.security" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end }}
{{- define "my-home.apiEnv" -}}
- name: NODE_ENV
  value: production
- name: APP_COMMIT
  value: {{ .Chart.AppVersion | quote }}
- name: APP_RELEASE
  value: {{ .Chart.Version | quote }}
- name: LOG_LEVEL
  value: {{ .Values.api.logLevel | quote }}
- name: MIGRATE_ON_START
  value: "false"
- name: SEED_ON_START
  value: "false"
- name: AGENT_USERNAMES
  value: {{ .Values.api.agentUsernames | quote }}
- name: API_REQUIRED_GROUPS
  value: {{ .Values.api.requiredGroups | quote }}
{{- with .Values.environment }}
- name: ENVIRONMENT_NAME
  value: {{ . | quote }}
- name: PUBLIC_ORIGIN
  value: {{ index $.Values.api.publicOrigin . | quote }}
- name: MCP_ENABLED
  value: {{ index $.Values.api.mcp.enabled . | quote }}
- name: MCP_APP_ENABLED
  value: {{ index $.Values.api.mcp.app.enabled . | quote }}
- name: AGENT_HQ_LIVE
  value: {{ index $.Values.api.agentHqLive . | quote }}
- name: WEB_URL
  value: "http://{{ $.Release.Name }}-web:8080"
{{- end }}
{{- if include "my-home.render" . }}
- name: RENDER_URL
  value: "http://{{ .Release.Name }}-render:3100"
{{- end }}
{{- if include "my-home.masks" . }}
- name: MASKS_URL
  value: "http://{{ .Release.Name }}-masks:3200"
{{- end }}
- name: ANDROID_PRINCIPAL_HEADER
  value: {{ .Values.api.android.principalHeader | quote }}
- name: ANDROID_CONTEXT_KEY_ID
  valueFrom:
    secretKeyRef:
      name: {{ .Values.api.android.contextSecretName }}
      key: keyId
      optional: true
- name: ANDROID_CONTEXT_SIGNING_KEY
  valueFrom:
    secretKeyRef:
      name: {{ .Values.api.android.contextSecretName }}
      key: privateKey
      optional: true
- name: DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ .Values.database.secretName }}
      key: DATABASE_URL
{{- end }}
