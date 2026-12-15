pipeline {
 agent any
 options { disableConcurrentBuilds(); timestamps() }
 parameters { booleanParam(name: 'DEPLOY', defaultValue: false, description: 'Deploy to the configured local Docker Compose host') }
 stages {
  stage('Checkout') { steps { checkout scm } }
  stage('Install Dependencies') { steps { sh 'if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi' } }
  stage('Code Quality Checks') { steps { sh 'npm run check' } }
  stage('Run Tests') { steps { sh 'npm test' } }
  stage('Build Application') { steps { sh 'npm run build' } }
  stage('Build Docker Images') { steps { sh 'docker build -t printflow:$BUILD_NUMBER .' } }
  stage('Deploy') { when { expression { params.DEPLOY } } steps {
   withCredentials([file(credentialsId: 'printflow-env', variable: 'ENV_FILE')]) {
    sh 'set +x; umask 077; cp "$ENV_FILE" .env; docker compose up -d --build --wait'
   }
  } }
  stage('Health Check') { when { expression { params.DEPLOY } } steps { sh 'curl --fail --retry 12 --retry-delay 5 http://127.0.0.1:3000/health' } }
 }
 post { always { sh 'rm -f .env'; archiveArtifacts artifacts: 'dist/**', allowEmptyArchive: true } }
}
