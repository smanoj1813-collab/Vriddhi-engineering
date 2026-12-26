// src/modules/prep/PrepFigure.tsx
//
// The Visual Learning board renderer. It reads the PREP_IMAGE_URLS registry
// (src/modules/prep/prepPublicShared.tsx) and renders the topic's deterministic
// 1600x900 WebP board — the pipeline behind it is scripts/visual-boards.
//
// It is additive by design: topics with no registered board render nothing
// (no broken image, no empty card). The explanation markdown is rendered
// alongside it, never replaced by it.

import React from 'react';
import { Box, Typography } from '@mui/material';
import { PREP_IMAGE_URLS } from './prepPublicShared';

export function PrepFigure({ topicId, caption }: { topicId: string; caption?: string }) {
  const url = PREP_IMAGE_URLS[topicId];
  if (!url) return null;
  return (
    <Box sx={{ mb: 2.5 }}>
      <Typography
        variant="caption"
        sx={{ fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: 'text.secondary' }}
      >
        Visual learning board
      </Typography>
      <Box
        sx={{
          mt: 0.75,
          borderRadius: 2,
          overflow: 'hidden',
          border: '1px solid rgba(0,0,0,0.08)',
          bgcolor: '#fcfbf7',
        }}
      >
        <img
          src={url}
          alt={caption || 'Visual learning board'}
          loading="lazy"
          style={{ display: 'block', width: '100%', height: 'auto' }}
        />
      </Box>
      {caption ? (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block', lineHeight: 1.5 }}>
          {caption}
        </Typography>
      ) : null}
    </Box>
  );
}
