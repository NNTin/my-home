{{- define "distribution.selector" -}}
app.kubernetes.io/name: my-home-android-distribution
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}
{{- define "distribution.labels" -}}
{{ include "distribution.selector" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
my-home/environment: {{ .Values.environment | quote }}
{{- end }}
