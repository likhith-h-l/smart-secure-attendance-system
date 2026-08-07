FROM python:3.11-slim

WORKDIR /app

# Install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the application
COPY . .

# Set environment variables
ENV FLASK_APP=backend/app.py
ENV FLASK_DEBUG=false
ENV PORT=5000

# Expose port
EXPOSE 5000

# Start the application
CMD ["gunicorn", "--chdir", "backend", "app:create_app()", "--bind", "0.0.0.0:5000", "--workers", "2", "--timeout", "120"]
