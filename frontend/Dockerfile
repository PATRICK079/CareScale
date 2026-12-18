FROM node:22-slim
WORKDIR /srv
COPY package*.json ./
RUN npm ci
COPY . .
ENV NEXT_PUBLIC_DEMO=1 API_ORIGIN=http://api:8100
RUN npm run build
CMD ["npm","start","--","-p","3100"]
