import { useState } from 'react'
import { live } from '@aplat/engine'
import { file } from 'bun'

export const Canvas = () => [useState, live, file]
