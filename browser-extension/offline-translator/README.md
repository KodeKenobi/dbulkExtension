# Offline Dutch Translator Service

This local service uses Argos Translate to provide offline Dutch (`nl`) -> English (`en`) translation for the browser extension.

## Quick Start

1. Install dependencies:
   - `python -m pip install -r requirements.txt`
2. Install the Dutch model:
   - `python install_dutch_model.py`
3. Run local API server:
   - `python server.py`

The API listens on:

- `http://127.0.0.1:8765/translate`

## Request Format

POST JSON:

```json
{
  "q": ["Hallo wereld", "Hoe gaat het?"],
  "source": "nl",
  "target": "en"
}
```

Response JSON:

```json
{
  "translatedText": ["Hello world", "How are you?"],
  "source": "nl",
  "target": "en",
  "provider": "argoslocal"
}
```

## Notes

- This service enables CORS for local browser extension requests.
- Install additional Argos models if you want other source/target language pairs.
