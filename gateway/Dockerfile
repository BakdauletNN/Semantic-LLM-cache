# ---------- Этап 1: сборка браузерного клиента ----------
FROM node:24-alpine AS ui-build
WORKDIR /ui
COPY gateway/ui/package*.json ./
RUN npm ci
COPY gateway/ui/app.js gateway/ui/grpc-web.js ./
COPY proto/semantic.proto /proto/semantic.proto
RUN npm run build

# ---------- Этап 2: сборка приложения ----------
FROM eclipse-temurin:21-jdk AS build
WORKDIR /app

COPY gateway/.mvn .mvn
COPY gateway/mvnw gateway/pom.xml ./
RUN chmod +x mvnw

COPY gateway/src src
COPY --from=ui-build /src/main/resources/static/app.js src/main/resources/static/app.js
RUN ./mvnw -q package -DskipTests

# ---------- Этап 3: запуск ----------
FROM eclipse-temurin:21-jre
WORKDIR /app

COPY --from=build /app/target/*.jar app.jar

EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]