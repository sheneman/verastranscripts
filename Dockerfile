FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN mkdir -p /app/thumbnails

EXPOSE 9345

ENV VERAS_PORT=9345

CMD ["python", "app.py"]
