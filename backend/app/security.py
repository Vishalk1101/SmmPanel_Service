"""Secret-key hashing. Only a salted PBKDF2 hash is stored; the key itself is never saved."""
import hashlib, hmac, os

ROUNDS = 200_000

def hash_secret(secret: str) -> str:
    salt = os.urandom(16)
    return salt.hex() + "$" + hashlib.pbkdf2_hmac("sha256", secret.encode(), salt, ROUNDS).hex()

def verify_secret(secret: str, stored: str) -> bool:
    try: salt_hex, digest = stored.split("$")
    except ValueError: return False
    calc = hashlib.pbkdf2_hmac("sha256", secret.encode(), bytes.fromhex(salt_hex), ROUNDS).hex()
    return hmac.compare_digest(calc, digest)