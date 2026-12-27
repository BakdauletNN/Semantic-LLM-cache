FROM python:3.11-slim

WORKDIR /app
COPY ai/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY proto proto
COPY ai/app app
RUN python -m grpc_tools.protoc -Iproto --python_out=. --grpc_python_out=. proto/semantic.proto

EXPOSE 8000 50051
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
