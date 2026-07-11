DELETE FROM model_prices WHERE id IN
    ('price_gpt_5_6_terra', 'price_gpt_5_6_luna', 'price_gemini_3_1_pro', 'price_gemini_3_5_flash');
DROP TABLE IF EXISTS llm_calls;
DROP TABLE IF EXISTS conversation_messages;
DROP TABLE IF EXISTS conversations;
