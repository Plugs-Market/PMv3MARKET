-- Kit 4.150.0 (audit de sécurité F10 / F16 / F17) : le dossier public chat-images (tchat, avis)
-- n'accepte plus que des images, vidéos et sons, 50 Mo au plus par fichier. Un envoi par lien signé
-- avec un autre type (SVG, HTML…) est refusé par le stockage lui-même.
UPDATE storage.buckets
   SET allowed_mime_types = ARRAY[
         'image/jpeg', 'image/png', 'image/webp', 'image/gif',
         'video/mp4', 'video/webm', 'video/quicktime',
         'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/x-m4a'
       ],
       file_size_limit = 52428800
 WHERE id = 'chat-images';
