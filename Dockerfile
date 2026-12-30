FROM node:22-alpine
RUN apk add --no-cache unzip
WORKDIR /opt/morgan
COPY MORGAN_INTELLIGENCE_V3.zip /tmp/morgan-v3.zip
RUN unzip -q /tmp/morgan-v3.zip -d /opt/morgan && rm /tmp/morgan-v3.zip
WORKDIR /opt/morgan/MORGAN_INTELLIGENCE
RUN npm install --omit=dev
ENV NODE_ENV=production
EXPOSE 8788
CMD ["npm", "start"]
